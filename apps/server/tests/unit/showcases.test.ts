import assert from "node:assert/strict";
import test from "node:test";
import {
  formDefinitionSchema,
  formDestinationConfigSchema,
  isTemplateOwned,
  overlayFolder,
  overlayIssue,
  overlaySettingsOf,
  showcaseForms,
  showcaseOverlayIds,
  showcasePages,
  siteTemplate,
  templateContent,
} from "@repo/contracts";
import {
  planSitePatch,
  type StoredPage,
  templateRows,
} from "../../src/modules/pages/template-patch.js";

// The showcases (PRD 106) are template content: pages with ids the template
// owns, overlays whose settings save, and forms installed beside the pages
// that use them.

type Node = { type: { resolvedName: string }; props: Record<string, unknown> };
const nodes = (content: unknown) =>
  Object.values(content as Record<string, Node>);

test("every showcase is a template page, and an overlay has an id of the template's own", () => {
  for (const page of showcasePages) {
    assert.ok(
      siteTemplate.some((each) => each.slug === page.slug),
      `${page.slug} is in the site template`,
    );
    // Links and forms name an overlay by its id, so it's fixed.
    if (page.slug.startsWith(`${overlayFolder}/`))
      assert.ok(isTemplateOwned(page.id), page.slug);
  }
  const ids = showcasePages.flatMap((page) => page.id ?? []);
  assert.equal(new Set(ids).size, ids.length, "no two share an id");
  // Template rows carry the id, so the patch adds the page with it.
  const rows = templateRows();
  for (const page of showcasePages)
    assert.equal(rows.find((row) => row.slug === page.slug)?.id, page.id);
});

test("each showcase overlay's settings save, and each is one of the known ids", () => {
  const overlays = showcasePages.filter((page) =>
    page.slug.startsWith(`${overlayFolder}/`),
  );
  assert.deepEqual(
    overlays.map((page) => page.id).sort(),
    Object.values(showcaseOverlayIds).sort(),
  );
  for (const page of overlays) {
    const content = templateContent(page);
    const root = (content as Record<string, Node>).ROOT;
    assert.equal(overlayIssue(root?.props), null, page.slug);
    assert.ok(overlaySettingsOf(content), page.slug);
  }
  // A modal or slide-in never opens by itself on every page: at most one
  // opens on its own, and only on load-quiet rules (PRD 106's hard limits).
  const popups = overlays.filter((page) => {
    const settings = overlaySettingsOf(templateContent(page));
    return (
      settings &&
      (settings.kind === "modal" || settings.kind === "drawer") &&
      (settings.triggers.load ||
        settings.triggers.exitIntent ||
        settings.triggers.delay !== null ||
        settings.triggers.scroll !== null ||
        settings.triggers.view !== null ||
        settings.triggers.idle !== null ||
        settings.triggers.visitPages !== null ||
        settings.triggers.siteTime !== null ||
        settings.triggers.afterForm !== null)
    );
  });
  assert.ok(popups.length <= 1, popups.map((page) => page.slug).join(", "));
});

test("each showcase form is valid, and installed with a page that has its Form block", () => {
  const ids = showcaseForms.map((form) => form.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(
    new Set(showcaseForms.map((form) => form.slug)).size,
    showcaseForms.length,
  );
  for (const form of showcaseForms) {
    assert.ok(isTemplateOwned(form.id), form.id);
    assert.ok(formDefinitionSchema.safeParse(form.definition).success, form.id);
    for (const step of form.destinations)
      assert.ok(formDestinationConfigSchema.safeParse(step).success, form.id);
    const page = siteTemplate.find((each) => each.slug === form.usedBy);
    assert.ok(page, `${form.id} is used by ${form.usedBy}`);
    assert.ok(
      nodes(templateContent(page)).some(
        (node) =>
          node.type.resolvedName === "Form" && node.props.formId === form.id,
      ),
      `${form.usedBy} shows ${form.id}`,
    );
  }
  // Every Form block on a showcase names one of them.
  for (const page of showcasePages)
    for (const node of nodes(templateContent(page)))
      if (node.type.resolvedName === "Form")
        assert.ok(ids.includes(String(node.props.formId)), page.slug);
  // The Try it here form is a sandbox, and asks nothing personal.
  const sandbox = showcaseForms.filter(
    (form) => form.definition.settings.sandbox,
  );
  assert.equal(sandbox.length, 1);
  for (const form of sandbox) {
    assert.deepEqual(form.destinations, []);
    for (const step of form.definition.steps)
      for (const field of step.fields)
        assert.ok(
          !["email", "phone", "file"].includes(field.type),
          `${form.id} asks for ${field.type}`,
        );
  }
});

test("a showcase a person moved or deleted stays as they left it, whatever the release", () => {
  const rows = templateRows();
  const owned = rows.filter((row) => row.id);
  const [moved, removed] = owned;
  assert.ok(moved && removed);
  const stored = rows
    .filter((row) => row !== moved && row !== removed)
    .map(
      (row): StoredPage => ({
        id: row.id ?? `id-${row.slug}`,
        slug: row.slug,
        title: row.title,
        description: row.description,
        content: row.content,
        published: {
          title: row.title,
          description: row.description,
          content: row.content,
        },
        busy: [],
      }),
    );
  for (const installed of [true, false]) {
    const actions = new Map(
      planSitePatch({
        template: rows,
        stored,
        known: {},
        installed,
        gone: {
          moved: { [moved.slug]: "/somewhere-else" },
          removed: [removed.slug],
        },
      }).map((action) => [action.slug, action]),
    );
    const reason = (slug: string) => {
      const action = actions.get(slug);
      assert.equal(action?.kind, "leave", slug);
      return action?.kind === "leave" ? action.reason : "";
    };
    assert.match(reason(moved.slug), /at \/somewhere-else now/);
    assert.match(reason(removed.slug), /a person deleted the template's page/);
  }
  // Without either, a missing showcase is added.
  const fresh = planSitePatch({
    template: rows,
    stored,
    known: {},
    installed: true,
  }).find((action) => action.slug === moved.slug);
  assert.equal(fresh?.kind, "add");
});
