import assert from "node:assert/strict";
import test from "node:test";
import {
  codeVariantPathIssue,
  codeVariantsFolder,
  designTargetKind,
  designTaskCount,
  designTaskCreateSchema,
  designTaskPrompt,
  saveComponentVariantsSchema,
} from "@repo/contracts";
import { designTaskFilePattern } from "../../src/modules/design-tasks/service.js";

// Explore (PRD 109): what a design task may name, ask for and attach.

const view = { widths: [1280], state: null, theme: "light" as const };

test("a code component's variants go beside it, in its own folder, never over it", () => {
  const file = "packages/ui/src/button.tsx";
  assert.equal(codeVariantsFolder(file), "packages/ui/src/button.variants/");
  assert.equal(
    codeVariantPathIssue("packages/ui/src/button.variants/compact.tsx", file),
    null,
  );
  for (const path of [
    file,
    "packages/ui/src/button.variants/../button.tsx",
    "packages/ui/src/button.variants/nested/compact.tsx",
    "packages/ui/src/button.variants/Compact.tsx",
    "packages/ui/src/button.variants/compact.ts",
    "apps/server/src/app.ts",
  ])
    assert.ok(codeVariantPathIssue(path, file), path);
});

test("a target is a component view's id, and only Try a new feature goes without one", () => {
  assert.equal(designTargetKind("component:abc123"), "component");
  assert.equal(designTargetKind("ui:Button"), "ui");
  assert.equal(designTargetKind("block:PricingPlans"), "block");
  assert.equal(designTargetKind("feature:admin.Tile"), "feature");
  assert.equal(designTargetKind("page:/pricing"), null);
  assert.equal(designTargetKind("ui:../x"), null);
  assert.equal(designTargetKind("ui:a/b"), null);

  const ask = (task: Record<string, unknown>) =>
    designTaskCreateSchema.safeParse({ view, ...task }).success;
  assert.equal(ask({ target: "ui:Button", preset: "polish" }), true);
  assert.equal(ask({ target: null, preset: "polish" }), false);
  assert.equal(ask({ target: null, preset: "feature" }), true);
  assert.equal(
    ask({ target: "ui:Button", preset: "alternatives", count: 7 }),
    false,
  );
  assert.equal(
    ask({
      target: "ui:Button",
      preset: "polish",
      screenshots: Array.from({ length: 5 }, () => ({
        label: "x",
        width: 400,
      })),
    }),
    false,
    "four screenshots at most",
  );
  assert.equal(ask({ target: "ui:Button", preset: "polish", extra: 1 }), false);
});

test("alternatives ask for three by default, everything else for one", () => {
  assert.equal(designTaskCount({ preset: "alternatives" }), 3);
  assert.equal(designTaskCount({ preset: "alternatives", count: 6 }), 6);
  assert.equal(designTaskCount({ preset: "polish" }), 1);
});

test("the prompt names the task, the tools and that nothing changes until an admin applies", () => {
  const prompt = designTaskPrompt({
    id: "a".repeat(32),
    target: "component:card",
    targetName: "Pricing card",
    preset: "alternatives",
    count: 3,
    text: "Make it calmer",
  });
  assert.match(prompt, /make 3 alternatives of Pricing card/);
  assert.match(prompt, /get_component_context/);
  assert.match(prompt, /save_component_variants/);
  assert.match(prompt, /update_design_task/);
  assert.match(prompt, /Make it calmer/);
  assert.match(prompt, /nothing on the site changes/);
  assert.match(
    designTaskPrompt({
      id: "b".repeat(32),
      target: "ui:Button",
      targetName: "Button",
      preset: "polish",
      count: 1,
      text: "",
    }),
    /variants folder/,
  );
});

test("an agent saves variants or files, never both, and each says why", () => {
  const taskId = "c".repeat(32);
  const variant = {
    name: "Compact",
    note: "Less padding for dense lists",
    overrides: [{ layer: "cta", prop: "hidden", value: true }],
  };
  const save = (input: Record<string, unknown>) =>
    saveComponentVariantsSchema.safeParse({ taskId, ...input }).success;
  assert.equal(save({ variants: [variant] }), true);
  assert.equal(save({}), false);
  assert.equal(
    save({
      variants: [variant],
      files: [{ path: "a.variants/b.tsx", name: "B", note: "c" }],
    }),
    false,
  );
  assert.equal(save({ variants: [{ ...variant, note: "" }] }), false);
  assert.equal(save({ variants: [{ ...variant, overrides: [] }] }), false);
  assert.equal(
    save({ variants: Array.from({ length: 7 }, () => variant) }),
    false,
  );
  assert.equal(
    saveComponentVariantsSchema.safeParse({
      taskId: "nope",
      variants: [variant],
    }).success,
    false,
  );
});

test("a task's files are its image and numbered screenshots, nothing else", () => {
  for (const name of ["image.webp", "shot-1.webp", "shot-4.webp"])
    assert.match(name, designTaskFilePattern);
  for (const name of [
    "../image.webp",
    "image.png",
    "shot-0.webp",
    "shot-10.webp",
    "original.webp",
  ])
    assert.doesNotMatch(name, designTaskFilePattern);
});
