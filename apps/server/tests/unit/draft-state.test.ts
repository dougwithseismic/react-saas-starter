import assert from "node:assert/strict";
import test from "node:test";
import { draftState } from "../../src/modules/pages/service.js";

const content = {
  ROOT: { type: { resolvedName: "Container" }, props: {}, nodes: ["a"] },
  a: { type: { resolvedName: "PageHero" }, props: { title: "Hello" } },
};
const publishedAt = new Date("2026-11-28T10:00:00.000Z");
const later = new Date("2026-11-30T10:00:00.000Z");
const page = {
  title: "Home",
  description: "The home page",
  content,
  headCode: "",
  shareImage: "",
  noindex: false,
  inSiteSearch: true,
  // The live copy as Postgres hands it back: same values, keys reordered.
  published: {
    content: structuredClone(content),
    description: "The home page",
    title: "Home",
  },
  publishedAt,
  updatedAt: publishedAt,
};

test("a page never published has changes to publish", () => {
  assert.deepEqual(
    draftState({ ...page, published: null, publishedAt: null }),
    { status: "draft", hasUnpublishedChanges: true },
  );
});

test("a page saved after publishing without a change has nothing to publish", () => {
  assert.equal(draftState(page).hasUnpublishedChanges, false);
  assert.deepEqual(draftState({ ...page, updatedAt: later }), {
    status: "published",
    hasUnpublishedChanges: false,
  });
});

test("a page whose draft differs from the live copy has changes to publish", () => {
  const edited = structuredClone(content);
  edited.a.props.title = "Hello again";
  assert.equal(
    draftState({ ...page, content: edited, updatedAt: later })
      .hasUnpublishedChanges,
    true,
  );
  assert.equal(
    draftState({ ...page, title: "Start", updatedAt: later })
      .hasUnpublishedChanges,
    true,
  );
  // Page settings that publish with the page count too.
  assert.equal(
    draftState({ ...page, noindex: true, updatedAt: later })
      .hasUnpublishedChanges,
    true,
  );
});

test("an unpublished page saved since keeps its changes", () => {
  assert.equal(
    draftState({ ...page, published: null, updatedAt: later })
      .hasUnpublishedChanges,
    true,
  );
});
