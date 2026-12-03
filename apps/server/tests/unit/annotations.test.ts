import assert from "node:assert/strict";
import test from "node:test";
import {
  annotationCreateSchema,
  annotationPath,
  annotationReview,
  annotationReviewPath,
  annotationStatus,
  compareComponentSideSchema,
  componentVariantOf,
  componentVariantSide,
  designTaskCreateSchema,
  designTaskPrompt,
  isAnnotationElementLabel,
  markAnnotationFixedSchema,
} from "@repo/contracts";

// Annotate (PRD 111, part A): where a note is with the agent, where its
// review opens, and what a note and the agent may send.

const task = (
  status: "open" | "in_progress" | "needs_input" | "done" | "cancelled",
  variants: string[] = [],
  files: unknown[] = [],
) => ({ status, variants, files });

test("a note is open, waiting, in progress or ready until a person resolves it", () => {
  const at = new Date();
  const of = (
    t: ReturnType<typeof task> | null,
    extra: { resolvedAt?: Date; fixedAt?: Date } = {},
  ) =>
    annotationStatus({
      resolvedAt: extra.resolvedAt ?? null,
      fixedAt: extra.fixedAt ?? null,
      task: t,
    });
  assert.equal(of(null), "open");
  assert.equal(of(task("open")), "waiting");
  assert.equal(of(task("in_progress")), "in_progress");
  assert.equal(of(task("needs_input")), "in_progress");
  assert.equal(of(task("in_progress", ["v1"])), "ready");
  assert.equal(of(task("in_progress", [], [{ path: "x" }])), "ready");
  assert.equal(of(task("done")), "ready");
  assert.equal(of(null, { fixedAt: at }), "ready");
  // A closed task the agent never answered: open again, to send again.
  assert.equal(of(task("cancelled")), "open");
  assert.equal(of(task("cancelled", ["v1"])), "open");
  // Only a person resolves it, whatever the agent did.
  assert.equal(
    of(task("done", ["v1"]), { resolvedAt: at, fixedAt: at }),
    "resolved",
  );
});

test("a ready note reviews a reusable component's newest variant against what it was pinned on", () => {
  const id = "component:abc";
  assert.deepEqual(
    annotationReview({
      component: id,
      variant: null,
      task: task("done", ["v1", "v2"]),
    }),
    { component: id, variant: "v2" },
  );
  assert.deepEqual(
    annotationReview({
      component: id,
      variant: "v1",
      task: task("done", ["v2"]),
    }),
    { component: id, variant: "v2", base: "v1" },
  );
  // Nothing saved: its own view is the place.
  assert.equal(
    annotationReview({ component: id, variant: null, task: null }),
    null,
  );
  // A code component compares against main.
  assert.deepEqual(
    annotationReview({ component: "ui:Button", variant: null, task: null }),
    { component: "ui:Button" },
  );
  assert.equal(
    annotationReviewPath({
      component: id,
      review: { component: id, variant: "v2", base: "v1" },
    }),
    "/admin/design/compare?component=component%3Aabc&variant=v2&base=v1",
  );
  assert.equal(
    annotationReviewPath({ component: id, review: null }),
    "/admin/design/c/component%3Aabc?panel=notes",
  );
  assert.equal(
    annotationPath({ id: "n1", component: "ui:Button" }),
    "/admin/design/c/ui%3AButton?panel=notes&note=n1",
  );
});

test("compare names a component's main, one of its variants or its live copy, and nothing else", () => {
  assert.equal(componentVariantSide("v1"), "c.v1");
  assert.equal(componentVariantOf("c.v1"), "v1");
  assert.equal(componentVariantOf("main"), null);
  assert.equal(componentVariantOf("live"), null);
  // `live` is its published main, a review board's before (PRD 112).
  for (const side of ["main", "live", "c.v1", "c.a_b-C"])
    assert.ok(compareComponentSideSchema.safeParse(side).success, side);
  for (const side of ["draft", "c.", "c.<b>", "v.1", "c.a/b"])
    assert.equal(
      compareComponentSideSchema.safeParse(side).success,
      false,
      side,
    );
});

test("a note takes a component's id, a pin in range and nothing more", () => {
  const pin = {
    state: "Hover",
    width: 390,
    theme: "light",
    element: { name: "Button", path: "0.1.2" },
    x: 0.5,
    y: 0.5,
    frameX: 10,
    frameY: 20,
    view: "workshop",
  };
  const ok = { component: "block:PricingPlans", pin, body: "Too tight" };
  assert.equal(annotationCreateSchema.parse(ok).variant, null);
  for (const bad of [
    { ...ok, component: "pricing" },
    { ...ok, pin: { ...pin, width: 239 } },
    { ...ok, pin: { ...pin, x: 1.5 } },
    { ...ok, pin: { ...pin, element: { name: "Button", path: "a.b" } } },
    { ...ok, pin: { ...pin, element: { name: "", path: "" } } },
    { ...ok, pin: { ...pin, state: "Ask Margot" } },
    { ...ok, pin: { ...pin, state: "margot07700900461" } },
    { ...ok, pin: { ...pin, state: "" } },
    { ...ok, pin: { ...pin, extra: true } },
    { ...ok, variant: "../x" },
    { ...ok, body: "" },
  ])
    assert.equal(
      annotationCreateSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad),
    );
  // An agent can say a note is fixed, never resolved.
  const id = crypto.randomUUID();
  assert.ok(markAnnotationFixedSchema.safeParse({ annotationId: id }).success);
  assert.equal(
    markAnnotationFixedSchema.safeParse({ annotationId: id, resolved: true })
      .success,
    false,
  );
});

test("a pin's element and state are named as the app names them, never in a person's words", () => {
  for (const name of [
    "Button",
    "Menu item",
    "Price card",
    "Card header",
    "Hover:bg card",
    "H1",
  ])
    assert.ok(isAnnotationElementLabel(name), name);
  for (const name of [
    "Margot Quillfeather",
    "margot",
    "Ask margot@fernmail.example",
    "Call 07700 900461",
    "Call  me",
    "PricingPlans",
  ])
    assert.equal(isAnnotationElementLabel(name), false, name);
  const pin = (state: string | null) => ({
    component: "ui:Button",
    pin: {
      state,
      width: 390,
      theme: "light",
      element: { name: "Button", path: "0" },
      x: 0,
      y: 0,
      frameX: 0,
      frameY: 0,
      view: "workshop",
    },
    body: "x",
  });
  for (const state of [null, "default", "hover", "readOnly", "danger-solid"])
    assert.ok(annotationCreateSchema.safeParse(pin(state)).success, `${state}`);
  for (const state of ["Ask Margot", "07700900461", "a07700900461", "-x", ""])
    assert.equal(
      annotationCreateSchema.safeParse(pin(state)).success,
      false,
      state,
    );
});

test("only a note makes a fix task; its prompt points the agent at the note", () => {
  const view = { widths: [390], state: null, theme: "light" as const };
  // An admin's Explore asks can't be Fix a note: that comes from a note.
  assert.equal(
    designTaskCreateSchema.safeParse({
      target: "ui:Button",
      preset: "fix",
      view,
      screenshots: [],
    }).success,
    false,
  );
  const prompt = designTaskPrompt({
    id: "t1",
    target: "ui:Button",
    targetName: "Button",
    preset: "fix",
    count: 1,
    text: "More contrast",
    view: { ...view, states: [] },
  } as unknown as Parameters<typeof designTaskPrompt>[0]);
  assert.match(prompt, /More contrast/);
  assert.match(prompt, /list_annotations/);
  assert.match(prompt, /mark_annotation_fixed/);
});
