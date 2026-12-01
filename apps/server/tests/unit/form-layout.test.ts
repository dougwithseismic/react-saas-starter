import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultFormSettings,
  deriveForm,
  type FormDefinition,
  type FormField,
  type FormLayout,
  formDefinitionSchema,
  formLayoutIssues,
  formLayoutLimits,
  formLayoutSchema,
  formLimits,
  inflateFormLayout,
  layoutFromDefinition,
  layoutHasBlocks,
  type PageContent,
  reconcileFormLayout,
} from "@repo/contracts";

// PRD 87, part B: the Form screen's layout, its checks, and how it follows
// a definition written without it.

const field = (id: string, label = id): FormField => ({
  id,
  key: id,
  type: "text",
  label,
});

const definition = (
  steps: { id: string; fields: string[]; title?: string }[],
): FormDefinition => ({
  steps: steps.map((step) => ({
    id: step.id,
    ...(step.title ? { title: step.title } : {}),
    fields: step.fields.map((id) => field(id)),
  })),
  settings: defaultFormSettings,
});

const node = (
  name: string,
  props: Record<string, unknown>,
  parent: string,
  nodes: string[] = [],
): PageContent[string] => ({
  type: { resolvedName: name } as PageContent[string]["type"],
  isCanvas: nodes.length > 0 || name === "Stack" || name === "FormStep",
  props,
  displayName: name,
  custom: {},
  hidden: false,
  nodes,
  linkedNodes: {},
  parent,
});

/** The blocks in each step, in order, as field ids or block names. */
function outline(layout: FormLayout | PageContent) {
  const nodes = layout as unknown as Record<
    string,
    {
      type: { resolvedName: string };
      props: Record<string, unknown>;
      nodes: string[];
    }
  >;
  return (nodes.ROOT?.nodes ?? []).map((stepId) => {
    const step = nodes[stepId];
    return {
      step: step?.props.stepId,
      blocks: (step?.nodes ?? []).map((id) => {
        const block = nodes[id];
        return block?.type.resolvedName === "FormField"
          ? String(block.props.fieldId)
          : `[${block?.props.text ?? block?.type.resolvedName}]`;
      }),
    };
  });
}

/** A layout: a step with a heading, a field, an image, a field. */
function designed(): FormLayout {
  const base = layoutFromDefinition(
    definition([
      { id: "s1", fields: ["a", "b"] },
      { id: "s2", fields: ["c"] },
    ]),
  );
  const nodes = structuredClone(base) as PageContent;
  const step = nodes["step-s1"] as PageContent[string];
  nodes.intro = node("Text", { text: "Intro" }, "step-s1");
  nodes.photo = node("Image", { src: "/photo.png", alt: "" }, "step-s1");
  step.nodes = ["intro", "field-a", "photo", "field-b"];
  return nodes as FormLayout;
}

test("a form without a layout gets one, field for field", () => {
  const form = definition([
    { id: "s1", fields: ["a", "b"] },
    { id: "s2", fields: ["c"] },
  ]);
  const layout = layoutFromDefinition(form);
  assert.ok(formLayoutSchema.safeParse(layout).success);
  assert.deepEqual(outline(layout), [
    { step: "s1", blocks: ["a", "b"] },
    { step: "s2", blocks: ["c"] },
  ]);
  assert.deepEqual(formLayoutIssues(layout, form), []);
  assert.equal(layoutHasBlocks(layout), false);
  // Transparent, so the form's tone shows through.
  assert.equal(layout.ROOT?.props.background, "transparent");
});

test("the layout takes any site block between fields", () => {
  const layout = designed();
  const parsed = formLayoutSchema.safeParse(layout);
  assert.ok(parsed.success, String(parsed.error?.message));
  assert.equal(layoutHasBlocks(layout), true);
});

test("the layout refuses what a form can't hold", () => {
  const refuse = (change: (nodes: PageContent) => void, message: RegExp) => {
    const nodes = structuredClone(designed()) as PageContent;
    change(nodes);
    const parsed = formLayoutSchema.safeParse(nodes);
    assert.equal(parsed.success, false, `expected ${message}`);
    assert.match(parsed.error?.message ?? "", message);
  };
  // No form inside a form, no site parts, no split tests.
  refuse((nodes) => {
    nodes.inner = node("Form", { formId: "x" }, "step-s1");
    nodes["step-s1"]?.nodes.push("inner");
  }, /can't hold a Form block/);
  refuse((nodes) => {
    nodes.nav = node("SiteNav", {}, "step-s1");
    nodes["step-s1"]?.nodes.push("nav");
  }, /can't hold a SiteNav block/);
  refuse((nodes) => {
    nodes.test = node("SplitTest", {}, "step-s1");
    nodes["step-s1"]?.nodes.push("test");
  }, /can't hold a SplitTest block/);
  // Nor a Locked block (PRD 94): a form goes to every visitor as it is.
  refuse((nodes) => {
    nodes.lock = node("Locked", { rule: { paid: true } }, "step-s1");
    nodes["step-s1"]?.nodes.push("lock");
  }, /can't hold a Locked block/);
  // Nor a site section: several hold a form of their own.
  for (const name of [
    "EmailSignup",
    "ConsultForm",
    "GatedDownload",
    "BookCall",
    "SiteSearch",
    "HomeHero",
  ])
    refuse(
      (nodes) => {
        nodes.section = node(name, {}, "step-s1");
        nodes["step-s1"]?.nodes.push("section");
      },
      new RegExp(`can't hold a ${name} block`),
    );
  // Blocks sit inside steps; fields sit directly in steps.
  refuse((nodes) => {
    nodes.loose = node("Text", { text: "Loose" }, "ROOT");
    nodes.ROOT?.nodes.push("loose");
  }, /inside one of its steps/);
  refuse((nodes) => {
    nodes.box = node("Stack", {}, "step-s1", ["field-b"]);
    const step = nodes["step-s1"] as PageContent[string];
    step.nodes = ["intro", "field-a", "photo", "box"];
  }, /directly in one of the form's steps/);
  refuse((nodes) => {
    nodes.again = node("FormStep", { stepId: "s9" }, "step-s1");
    nodes["step-s1"]?.nodes.push("again");
  }, /top of the form/);
  // Steps and fields carry only their ids, each once.
  refuse((nodes) => {
    (nodes["field-a"] as PageContent[string]).props.field = field("a");
  }, /names its field by id/);
  refuse((nodes) => {
    nodes.twice = node("FormField", { fieldId: "a" }, "step-s1");
    nodes["step-s1"]?.nodes.push("twice");
  }, /on the form twice/);
  refuse((nodes) => {
    (nodes["field-a"] as PageContent[string]).hidden = true;
  }, /can't be hidden/);
  // Page rules still apply: safe links, no overlays, a size cap.
  refuse((nodes) => {
    (nodes.photo as PageContent[string]).props.src = "javascript:alert(1)";
  }, /Links must start/);
  refuse((nodes) => {
    (nodes.ROOT as PageContent[string]).props.overlay = { kind: "popup" };
  }, /overlay/);
  // Two blocks already: 599 more is one too many.
  refuse((nodes) => {
    for (let n = 0; n < 599; n += 1) {
      nodes[`t${n}`] = node("Text", { text: "x" }, "step-s2");
      nodes["step-s2"]?.nodes.push(`t${n}`);
    }
  }, /A form can hold up to 600 blocks around its fields/);
});

test("the cap counts blocks, so added fields never make a layout unreadable", () => {
  assert.equal(
    formLayoutLimits.nodes,
    formLayoutLimits.blocks + 1 + formLimits.steps + formLimits.fields,
  );
  // As many blocks as a form takes, around one field.
  const nodes = structuredClone(designed()) as PageContent;
  for (let n = 0; n < formLayoutLimits.blocks - 2; n += 1) {
    nodes[`t${n}`] = node("Text", { text: "x" }, "step-s2");
    nodes["step-s2"]?.nodes.push(`t${n}`);
  }
  assert.ok(formLayoutSchema.safeParse(nodes).success);
  // An agent fills the form to its limits: the layout still reads.
  const full = definition(
    Array.from({ length: formLimits.steps }, (_, step) => ({
      id: `s${step + 1}`,
      fields: Array.from(
        { length: formLimits.fields / formLimits.steps },
        (_, at) => (step === 0 && at < 2 ? ["a", "b"][at] : `f${step}x${at}`),
      ) as string[],
    })),
  );
  assert.ok(formDefinitionSchema.safeParse(full).success);
  const grown = reconcileFormLayout(nodes, full);
  const parsed = formLayoutSchema.safeParse(grown);
  assert.ok(parsed.success, String(parsed.error?.message));
  assert.equal(Object.keys(grown).length, formLayoutLimits.nodes);
});

test("a save checks the layout names only the form's steps and fields", () => {
  const layout = designed();
  const form = definition([
    { id: "s1", fields: ["a", "b"] },
    { id: "s2", fields: ["c"] },
  ]);
  assert.deepEqual(formLayoutIssues(layout, form), []);
  const without = definition([
    { id: "s1", fields: ["a"] },
    { id: "s2", fields: ["c"] },
  ]);
  assert.deepEqual(formLayoutIssues(layout, without), [
    "The layout has a field the form doesn't",
  ]);
  const oneStep = definition([{ id: "s1", fields: ["a", "b", "c"] }]);
  assert.deepEqual(formLayoutIssues(layout, oneStep), [
    "The layout has a step the form doesn't",
  ]);
});

test("a field added at the end appears in its step after the last field", () => {
  const layout = designed();
  const form = definition([
    { id: "s1", fields: ["a", "b", "d"] },
    { id: "s2", fields: ["c"] },
  ]);
  const next = reconcileFormLayout(layout, form);
  assert.deepEqual(outline(next), [
    { step: "s1", blocks: ["[Intro]", "a", "[Image]", "b", "d"] },
    { step: "s2", blocks: ["c"] },
  ]);
  assert.ok(formLayoutSchema.safeParse(next).success);
  assert.deepEqual(formLayoutIssues(next, form), []);
});

test("a field added in the middle appears after the field before it", () => {
  const form = definition([
    { id: "s1", fields: ["n", "a", "m", "b"] },
    { id: "s2", fields: ["c"] },
  ]);
  const next = reconcileFormLayout(designed(), form);
  // The new first field goes before the others; the image stays after a.
  assert.deepEqual(outline(next)[0]?.blocks, [
    "[Intro]",
    "n",
    "a",
    "m",
    "[Image]",
    "b",
  ]);
});

test("a block whose field is gone is dropped, and so is a gone step's", () => {
  const form = definition([{ id: "s1", fields: ["b"] }]);
  const next = reconcileFormLayout(designed(), form);
  assert.deepEqual(outline(next), [
    { step: "s1", blocks: ["[Intro]", "[Image]", "b"] },
  ]);
  assert.equal(next["field-a"], undefined);
  assert.equal(next["step-s2"], undefined);
  assert.equal(next["field-c"], undefined);
});

/** Three steps, each with a block around its field. */
function threeSteps(): FormLayout {
  const nodes = structuredClone(
    layoutFromDefinition(
      definition([
        { id: "s1", fields: ["a"] },
        { id: "s2", fields: ["b"] },
        { id: "s3", fields: ["c"] },
      ]),
    ),
  ) as PageContent;
  for (const [step, text, field] of [
    ["s1", "One", "a"],
    ["s2", "Two", "b"],
    ["s3", "Three", "c"],
  ] as const) {
    nodes[text] = node("Text", { text }, `step-${step}`);
    (nodes[`step-${step}`] as PageContent[string]).nodes = [
      text,
      `field-${field}`,
    ];
  }
  return nodes as FormLayout;
}

test("steps whose ids changed keep their blocks, fields in place", () => {
  // An agent redrafts the form with new step ids.
  const form = definition([
    { id: "n1", fields: ["a", "b"] },
    { id: "n2", fields: ["c"] },
  ]);
  const next = reconcileFormLayout(designed(), form);
  assert.deepEqual(outline(next), [
    { step: "n1", blocks: ["[Intro]", "a", "[Image]", "b"] },
    { step: "n2", blocks: ["c"] },
  ]);
  assert.ok(formLayoutSchema.safeParse(next).success);
  assert.deepEqual(formLayoutIssues(next, form), []);
  // The old ids back put everything back.
  const back = definition([
    { id: "s1", fields: ["a", "b"] },
    { id: "s2", fields: ["c"] },
  ]);
  assert.deepEqual(
    outline(reconcileFormLayout(next, back)),
    outline(designed()),
  );
});

test("a removed step's blocks join the step in its place, or the last", () => {
  // The middle step goes: its blocks join the next one, before its own.
  const middle = definition([
    { id: "s1", fields: ["a"] },
    { id: "s3", fields: ["b", "c"] },
  ]);
  assert.deepEqual(outline(reconcileFormLayout(threeSteps(), middle)), [
    { step: "s1", blocks: ["[One]", "a"] },
    { step: "s3", blocks: ["[Two]", "b", "[Three]", "c"] },
  ]);
  // The last step goes: its blocks join the step now last, after its own.
  const last = definition([
    { id: "s1", fields: ["a"] },
    { id: "s2", fields: ["b", "c"] },
  ]);
  assert.deepEqual(outline(reconcileFormLayout(threeSteps(), last)), [
    { step: "s1", blocks: ["[One]", "a"] },
    { step: "s2", blocks: ["[Two]", "b", "[Three]", "c"] },
  ]);
  // Down to one step, with new ids: every block is still there, in order.
  const one = definition([{ id: "x", fields: ["c", "b", "a"] }]);
  const merged = reconcileFormLayout(threeSteps(), one);
  assert.deepEqual(outline(merged), [
    { step: "x", blocks: ["[One]", "c", "[Two]", "b", "[Three]", "a"] },
  ]);
  assert.ok(formLayoutSchema.safeParse(merged).success);
  assert.deepEqual(reconcileFormLayout(merged, one), merged);
});

test("a field moved to another step takes its block along", () => {
  const form = definition([
    { id: "s1", fields: ["a"] },
    { id: "s2", fields: ["c", "b"] },
  ]);
  const next = reconcileFormLayout(designed(), form);
  assert.deepEqual(outline(next), [
    { step: "s1", blocks: ["[Intro]", "a", "[Image]"] },
    { step: "s2", blocks: ["c", "b"] },
  ]);
  // The same block, now in the second step.
  assert.equal(next["field-b"]?.parent, "step-s2");
});

test("reordered fields fill their places, so blocks between them stay", () => {
  const form = definition([
    { id: "s1", fields: ["b", "a"] },
    { id: "s2", fields: ["c"] },
  ]);
  const next = reconcileFormLayout(designed(), form);
  assert.deepEqual(outline(next)[0]?.blocks, ["[Intro]", "b", "[Image]", "a"]);
});

test("steps follow the definition: reordered, new and removed", () => {
  const form = definition([
    { id: "s3", fields: ["d"] },
    { id: "s2", fields: ["c"] },
    { id: "s1", fields: ["a", "b"] },
  ]);
  const next = reconcileFormLayout(designed(), form);
  assert.deepEqual(
    outline(next).map((step) => step.step),
    ["s3", "s2", "s1"],
  );
  assert.deepEqual(outline(next)[0]?.blocks, ["d"]);
  // The designed step keeps its blocks.
  assert.deepEqual(outline(next)[2]?.blocks, ["[Intro]", "a", "[Image]", "b"]);
});

test("reconciling is deterministic and settles", () => {
  const form = definition([
    { id: "s2", fields: ["c", "a"] },
    { id: "s4", fields: ["e"] },
  ]);
  const once = reconcileFormLayout(designed(), form);
  assert.deepEqual(reconcileFormLayout(designed(), form), once);
  assert.deepEqual(reconcileFormLayout(once, form), once);
  assert.ok(formLayoutSchema.safeParse(once).success);
  // A layout that already matches comes back as it was.
  const layout = designed();
  assert.deepEqual(
    reconcileFormLayout(
      layout,
      definition([
        { id: "s1", fields: ["a", "b"] },
        { id: "s2", fields: ["c"] },
      ]),
    ),
    layout,
  );
});

test("new blocks never take an id another block has", () => {
  const layout = structuredClone(designed()) as PageContent;
  // A text block already called field-d.
  layout["field-d"] = node("Text", { text: "Taken" }, "step-s2");
  layout["step-s2"]?.nodes.push("field-d");
  const next = reconcileFormLayout(
    layout,
    definition([
      { id: "s1", fields: ["a", "b"] },
      { id: "s2", fields: ["c", "d"] },
    ]),
  );
  assert.equal(next["field-d"]?.type.resolvedName, "Text");
  assert.equal(next["field-d-2"]?.props.fieldId, "d");
  assert.deepEqual(outline(next)[1]?.blocks, ["c", "d", "[Taken]"]);
});

test("misplaced, hidden and duplicate blocks are put right", () => {
  const nodes = structuredClone(designed()) as PageContent;
  // A field hidden, a stray text at the top, a field twice, a step twice.
  (nodes["field-a"] as PageContent[string]).hidden = true;
  nodes.loose = node("Text", { text: "Loose" }, "ROOT");
  nodes.twice = node("FormField", { fieldId: "b" }, "step-s2");
  nodes.again = node("FormStep", { stepId: "s1" }, "ROOT");
  (nodes.ROOT as PageContent[string]).nodes.push("loose", "again");
  nodes["step-s2"]?.nodes.push("twice");
  const next = reconcileFormLayout(
    nodes,
    definition([
      { id: "s1", fields: ["a", "b"] },
      { id: "s2", fields: ["c"] },
    ]),
  );
  assert.deepEqual(outline(next), [
    { step: "s1", blocks: ["[Intro]", "a", "[Image]", "b"] },
    { step: "s2", blocks: ["c"] },
  ]);
  assert.equal(next["field-a"]?.hidden, false);
  assert.equal(next.loose, undefined);
  assert.ok(formLayoutSchema.safeParse(next).success);
});

test("the editor's tree gives back the definition and the layout", () => {
  const form = definition([
    { id: "s1", fields: ["a", "b"], title: "About you" },
    { id: "s2", fields: ["c"] },
  ]);
  const second = form.steps[1];
  assert.ok(second);
  second.showIf = {
    match: "all",
    conditions: [{ field: "a", op: "filled" }],
  };
  const tree = inflateFormLayout(designed(), form);
  assert.deepEqual(tree["field-a"]?.props.field, form.steps[0]?.fields[0]);
  assert.equal(
    (tree["step-s1"]?.props.step as { title?: string } | undefined)?.title,
    "About you",
  );
  const back = deriveForm(tree, form.settings);
  assert.deepEqual(back.definition, form);
  assert.deepEqual(back.layout, designed());
  assert.ok(formDefinitionSchema.safeParse(back.definition).success);

  // Moving a field between steps in the tree moves it in the definition.
  const moved = structuredClone(tree);
  (moved["step-s1"] as PageContent[string]).nodes = [
    "intro",
    "field-a",
    "photo",
  ];
  (moved["step-s2"] as PageContent[string]).nodes = ["field-b", "field-c"];
  (moved["field-b"] as PageContent[string]).parent = "step-s2";
  const after = deriveForm(moved, form.settings);
  assert.deepEqual(
    after.definition.steps.map((step) => step.fields.map((f) => f.id)),
    [["a"], ["b", "c"]],
  );

  // Deleting a field drops the rules that read it; undoing (the old tree)
  // brings them back.
  const deleted = structuredClone(tree);
  delete deleted["field-a"];
  (deleted["step-s1"] as PageContent[string]).nodes = [
    "intro",
    "photo",
    "field-b",
  ];
  const without = deriveForm(deleted, form.settings);
  assert.equal(without.definition.steps[1]?.showIf, undefined);
  assert.equal(without.layout["field-a"], undefined);
  assert.ok(formDefinitionSchema.safeParse(without.definition).success);
  assert.deepEqual(deriveForm(tree, form.settings).definition, form);
});
