import assert from "node:assert/strict";
import test from "node:test";
import {
  annotationDigest,
  annotationDrawnIn,
  annotationFixable,
  annotationLimits,
  annotationListQuerySchema,
  annotationPath,
  annotationTargetSchema,
  appRoutePath,
  isAppRouteTarget,
} from "@repo/contracts";

// Annotate (PRD 111, part B): notes on app routes and on the Map, where
// their links open, and the daily email.

test("a note takes a component's id or a static app route's, nothing else", () => {
  for (const ok of [
    "ui:Button",
    "component:pricing-card",
    "route:/admin/users",
    "route:/",
  ])
    assert.equal(annotationTargetSchema.safeParse(ok).success, true, ok);
  for (const bad of [
    "site:home",
    "route:admin",
    "route:/admin/users/$userId",
    "route:/a/{-$lang}",
    "route:/a b",
    `route:/${"a".repeat(220)}`,
    "nothing",
  ])
    assert.equal(annotationTargetSchema.safeParse(bad).success, false, bad);
  assert.equal(isAppRouteTarget("route:/admin/users"), true);
  assert.equal(isAppRouteTarget("ui:Button"), false);
  assert.equal(appRoutePath("route:/admin/users"), "/admin/users");
  // Only a component's note becomes a fix task.
  assert.equal(annotationFixable("ui:Button"), true);
  assert.equal(annotationFixable("route:/admin/users"), false);
});

test("a pin is drawn only in the kind of view it was pinned in", () => {
  // The workshop and compare draw the same frames.
  assert.equal(annotationDrawnIn("workshop", "compare"), true);
  assert.equal(annotationDrawnIn("compare", "workshop"), true);
  assert.equal(annotationDrawnIn("page", "page"), true);
  assert.equal(annotationDrawnIn("map", "map"), true);
  assert.equal(annotationDrawnIn("map", "workshop"), false);
  assert.equal(annotationDrawnIn("workshop", "page"), false);
  assert.equal(annotationDrawnIn("page", "map"), false);
});

test("a note's link opens its view's notes, or for a Map note, the Map at its node", () => {
  const id = "0b7c2d1e-58c7-4a3c-9f6e-3d2a1b0c9e8f";
  assert.equal(
    annotationPath({ id, component: "route:/admin/users" }),
    `/admin/design/c/route%3A%2Fadmin%2Fusers?panel=notes&note=${id}`,
  );
  const map = new URL(
    annotationPath({ id, component: "ui:Button", view: "map" }),
    "https://x.test",
  );
  assert.equal(map.pathname, "/admin/design");
  assert.equal(map.searchParams.get("view"), "map");
  assert.equal(map.searchParams.get("node"), "ui:Button");
  assert.equal(map.searchParams.get("note"), id);
  // The Map reads only its own notes.
  assert.equal(
    annotationListQuerySchema.safeParse({ view: "map" }).success,
    true,
  );
  assert.equal(
    annotationListQuerySchema.safeParse({ view: "nope" }).success,
    false,
  );
});

test("the daily email lists unread mentions, then notes ready to review, with absolute links", () => {
  assert.equal(
    annotationDigest({ mentions: [], ready: [] }, "https://x.test"),
    null,
  );
  const one = annotationDigest(
    {
      mentions: [
        { title: "Ada on Button", href: "/admin/design/c/ui%3AButton" },
      ],
      ready: [],
    },
    "https://x.test",
  );
  assert.equal(one?.subject, "1 unread mention");
  assert.equal(
    one?.body,
    "Mentions you haven't read\n- Ada on Button: https://x.test/admin/design/c/ui%3AButton",
  );
  const both = annotationDigest(
    {
      mentions: [
        { title: "a", href: "/a" },
        { title: "b", href: "/b" },
      ],
      ready: [{ title: "c", href: "/c" }],
    },
    "https://x.test",
  );
  assert.equal(both?.subject, "2 unread mentions and 1 note ready to review");
  assert.match(
    both?.body ?? "",
    /\/b\n\nReady to review\n- c: https:\/\/x\.test\/c$/,
  );
  const many = Array.from({ length: annotationLimits.inbox + 3 }, (_, i) => ({
    title: `n${i}`,
    href: `/n${i}`,
  }));
  const capped = annotationDigest(
    { mentions: [], ready: many },
    "https://x.test",
  );
  assert.equal(capped?.subject, `${many.length} notes ready to review`);
  const lines = capped?.body.split("\n") ?? [];
  assert.equal(lines.length, annotationLimits.inbox + 2);
  assert.equal(lines.at(-1), "and 3 more in Admin → Design");
});
