import assert from "node:assert/strict";
import test from "node:test";
import {
  codeVariantPathIssue,
  codeVariantPathPattern,
  codeVariantSlug,
  codeVariantsFolder,
  designTargetKind,
  designTaskApplySchema,
  designTaskCount,
  designTaskCreateSchema,
  designTaskFileChangeSchema,
  designTaskPrompt,
  isVariantFile,
  newComponentPathIssue,
  saveComponentVariantsSchema,
  updateDesignTaskSchema,
  workshopFileOf,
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

// Part B: code variants drawn from the files, Apply as a task, and a new
// component's own file.

test("a code variant's path is a slug in a component's variants folder", () => {
  const path = "packages/ui/src/components/button.variants/compact.tsx";
  assert.match(path, codeVariantPathPattern);
  assert.equal(codeVariantSlug(path), "compact");
  assert.equal(isVariantFile(path), true);
  assert.equal(isVariantFile("packages/ui/src/components/button.tsx"), false);
  for (const each of [
    "button.variants/compact.tsx",
    "packages/ui/src/components/button.variants/Compact.tsx",
    "packages/ui/src/components/button.variants/../x.tsx",
    "/packages/ui/src/components/button.variants/compact.tsx",
    "packages/ui/src/components/button.variants/compact.ts",
  ])
    assert.doesNotMatch(each, codeVariantPathPattern, each);
});

test("Apply names a code component and one of its variant files", () => {
  const apply = (input: Record<string, unknown>) =>
    designTaskApplySchema.safeParse(input).success;
  const path = "packages/ui/src/components/button.variants/compact.tsx";
  assert.equal(apply({ target: "ui:Button", path }), true);
  assert.equal(
    apply({ target: "ui:Button", path, text: "Keep the icon" }),
    true,
  );
  assert.equal(
    apply({ target: "component:abc", path }),
    false,
    "a reusable component applies its variants itself",
  );
  assert.equal(
    apply({
      target: "ui:Button",
      path: "packages/ui/src/components/button.tsx",
    }),
    false,
  );
  assert.equal(apply({ target: "ui:Button", path, extra: 1 }), false);
  assert.equal(
    designTaskFileChangeSchema.safeParse({ path, discarded: true }).success,
    true,
  );
  assert.equal(designTaskFileChangeSchema.safeParse({ path }).success, false);
});

test("Try a new feature's component goes in the UI kit or a feature's folder, with its workshop beside it", () => {
  for (const path of [
    "packages/ui/src/components/rating.tsx",
    "apps/web/src/features/billing/plan-meter.tsx",
  ])
    assert.equal(newComponentPathIssue(path), null, path);
  for (const path of [
    "packages/ui/src/components/nested/rating.tsx",
    "packages/ui/src/components/Rating.tsx",
    "packages/ui/src/components/rating.workshop.tsx",
    "apps/web/src/features/design/new-thing.tsx",
    "apps/web/src/features/billing/plan.test.tsx",
    "apps/web/src/features/billing/../x.tsx",
    "apps/server/src/app.tsx",
  ])
    assert.ok(newComponentPathIssue(path), path);
  assert.equal(
    workshopFileOf("packages/ui/src/components/rating.tsx"),
    "packages/ui/src/components/rating.workshop.tsx",
  );
});

test("the prompt tells the agent what to delete, what to make the baseline, and where a new component goes", () => {
  const id = "d".repeat(32);
  const path = "packages/ui/src/components/button.variants/compact.tsx";
  const discarded = designTaskPrompt({
    id,
    target: "ui:Button",
    targetName: "Button",
    preset: "alternatives",
    count: 3,
    text: "",
    discarded: [path],
  });
  assert.match(discarded, /discarded/);
  assert.ok(discarded.includes(path));
  // A closed task comes back only to delete: its ask is over.
  const cleanUp = designTaskPrompt({
    id,
    target: "ui:Button",
    targetName: "Button",
    preset: "alternatives",
    count: 3,
    text: "",
    status: "done",
    discarded: [path],
  });
  assert.ok(cleanUp.includes(path));
  assert.match(cleanUp, /is done/);
  assert.match(cleanUp, /Make nothing else/);
  assert.doesNotMatch(cleanUp, /generate|Write each variant/);
  const applied = designTaskPrompt({
    id,
    target: "ui:Button",
    targetName: "Button",
    preset: "apply",
    count: 1,
    text: "",
    applyFrom: path,
  });
  assert.ok(applied.includes(`Make \`${path}\` the baseline`));
  assert.match(applied, /delete the whole variants folder/);
  assert.doesNotMatch(applied, /Write each variant as a file/);
  const created = designTaskPrompt({
    id,
    target: null,
    targetName: "",
    preset: "feature",
    count: 1,
    text: "A star rating",
  });
  assert.match(created, /\.workshop\.tsx/);
  assert.match(created, /uiWorkshopFiles/);
  assert.match(created, /save_component_variants/);
});

test("Open a pull request's prompt sends the agent to the bundle and back with the address", () => {
  const board = designTaskPrompt({
    id: "c".repeat(32),
    target: null,
    targetName: "New hero",
    preset: "ship",
    count: 1,
    text: "Base it on release/next",
    board: "d".repeat(32),
  });
  assert.match(
    board,
    /open a pull request for the design changes on the review board "New hero"/,
  );
  assert.match(board, /get_review_bundle with taskId "c{32}"/);
  assert.match(board, /screenshots/);
  assert.match(board, /Base it on release\/next/);
  assert.match(board, /never ask the admin for one/);
  assert.match(board, /prUrl/);
  assert.doesNotMatch(board, /get_component_context|save_component_variants/);
  const loose = designTaskPrompt({
    id: "e".repeat(32),
    target: null,
    targetName: "Code changes",
    preset: "ship",
    count: 1,
    text: "",
  });
  assert.match(loose, /the code changes since the last ship/);
  assert.doesNotMatch(loose, /The admin adds/);
});

test("a pull request's address is an https link, and only one", () => {
  const update = (prUrl: unknown) =>
    updateDesignTaskSchema.safeParse({
      taskId: "a".repeat(32),
      status: "done",
      prUrl,
    });
  assert.ok(update("https://github.com/acme/site/pull/42").success);
  assert.equal(
    update("  https://gitlab.com/acme/site/-/merge_requests/7 ").data?.prUrl,
    "https://gitlab.com/acme/site/-/merge_requests/7",
  );
  for (const bad of [
    "http://github.com/acme/site/pull/42",
    "javascript:alert(1)",
    "github.com/acme/site/pull/42",
    "https://github.com/acme/site/pull/42 https://evil.test",
    "https://",
    `https://github.com/${"a".repeat(500)}`,
    "",
  ])
    assert.ok(!update(bad).success, bad);
  assert.ok(
    updateDesignTaskSchema.safeParse({ taskId: "a".repeat(32), status: "done" })
      .success,
  );
});
