import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultMembersHome,
  formDefinitionSchema,
  formDestinationConfigSchema,
  formKeepsAnswersOnly,
  freeLessonPath,
  isSampleData,
  newsletterFeedPath,
  newsletterPath,
  overlayFolder,
  overlayHasAutoTrigger,
  overlayInterrupts,
  overlayIssue,
  overlaySettingsOf,
  overlayShowsOn,
  pageHasAddress,
  pagePath,
  showcaseForms,
  showcaseOverlayIds,
  showcasePages,
  sitemap,
  siteTemplate,
  templateContent,
  templateNewsletterIssues,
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
/**
 * An id of the template's own: `template_`, and never the demo seed's
 * `sample_`, which the server keeps out of what changes the live site.
 */
const templateOwned = (id: string | undefined) =>
  !!id?.startsWith("template_") && !isSampleData(id);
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
      assert.ok(templateOwned(page.id), page.slug);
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
});

test("on every template page, at most one overlay can interrupt by itself, at most once a visit, and banners never take its place", () => {
  const overlays = siteTemplate.flatMap((page) => {
    if (!page.slug.startsWith(`${overlayFolder}/`)) return [];
    const settings = overlaySettingsOf(templateContent(page));
    return settings ? [{ slug: page.slug, id: page.id, settings }] : [];
  });
  // Every kind but In place, which is part of the page.
  const automatic = overlays.filter(
    ({ settings }) =>
      settings.kind !== "inline" &&
      !settings.paused &&
      overlayHasAutoTrigger(settings),
  );
  const interrupting = automatic.filter(({ settings }) =>
    overlayInterrupts(settings.kind),
  );
  // Welcome back is one, and What's new is a banner beside it: this counts
  // something.
  assert.deepEqual(
    interrupting.map((each) => each.id),
    [showcaseOverlayIds.welcomeBack],
  );
  assert.ok(automatic.some((each) => each.id === showcaseOverlayIds.whatsNew));
  for (const each of automatic)
    if (each.settings.kind === "banner")
      assert.equal(overlayInterrupts(each.settings.kind), false, each.slug);
  for (const page of siteTemplate) {
    const here = interrupting.filter(({ settings }) =>
      overlayShowsOn(settings, page.slug),
    );
    assert.ok(
      here.length <= 1,
      `${page.slug}: ${here.map((each) => each.slug).join(", ")}`,
    );
  }
  // And each opens by itself at most once a visit.
  for (const { slug, settings } of interrupting)
    assert.notEqual(settings.frequency.cap, "always", slug);
});

test("each showcase form is valid, and installed with a page that has its Form block", () => {
  const ids = showcaseForms.map((form) => form.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(
    new Set(showcaseForms.map((form) => form.slug)).size,
    showcaseForms.length,
  );
  for (const form of showcaseForms) {
    assert.ok(templateOwned(form.id), form.id);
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
  // Each keeps only what it asks and the page it was sent from, as anyone
  // in the read-only demo can read their inboxes; and takes no typed text
  // but an email, so a stranger can't put words in front of the demo's
  // visitors or the agents that read it.
  for (const form of showcaseForms) {
    assert.ok(formKeepsAnswersOnly(form.definition.settings), form.id);
    for (const step of form.definition.steps)
      for (const field of step.fields)
        assert.ok(
          !["text", "textarea", "url", "phone", "file"].includes(field.type),
          `${form.id} takes ${field.type}`,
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

// PRD 106, part B: the features that landed since part A, running on the
// site itself.
const templatePage = (slug: string) => {
  const found = siteTemplate.find((each) => each.slug === slug);
  assert.ok(found, slug);
  return nodes(templateContent(found));
};
const marks = (slug: string) =>
  templatePage(slug)
    .filter((node) => node.type.resolvedName === "BuiltWith")
    .map((node) => node.props.feature);

test("the home page shows the community, and the newsletter's archive says what it's built with", () => {
  // The community follows the free lesson, in the film's second half.
  const film = templatePage("home").find(
    (node) => node.type.resolvedName === "FilmSplit",
  );
  const join = film?.props.afterPrimary as { label?: string; href?: string };
  assert.equal(join?.label, "Join with a free account");
  // Sign-up comes back to the community.
  assert.equal(
    join?.href,
    `${sitemap.signUp}?redirect=${encodeURIComponent(sitemap.community)}`,
  );
  assert.deepEqual(marks("newsletter/archive"), ["newsletter"]);
});

test("the header's Resources menu and the footer link the newsletter", () => {
  const linked = (slug: string) =>
    JSON.stringify(templatePage(slug)).match(
      new RegExp(`"label":"Newsletter"[^}]*"href":"${newsletterPath}"`),
    );
  assert.ok(linked("site-header"), "the header");
  assert.ok(linked("site-footer"), "the footer");
});

test("the newsletter's sample issues link only to pages a new site has", () => {
  const known = new Set([
    ...siteTemplate
      .filter((page) => pageHasAddress(page.slug))
      .map((page) => pagePath(page.slug)),
    // Addresses the template's features answer at, not pages of their own.
    sitemap.shop,
    sitemap.community,
    defaultMembersHome.path,
    newsletterFeedPath,
    freeLessonPath,
  ]);
  for (const post of templateNewsletterIssues) {
    assert.ok(templateOwned(post.id), post.id);
    assert.match(post.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    const links = [...post.body.matchAll(/\]\(([^)]+)\)/g)].map(
      (match) => match[1] ?? "",
    );
    assert.ok(links.length > 0, post.id);
    for (const href of links)
      assert.ok(known.has(href), `${post.id} links to ${href}`);
  }
  assert.equal(
    new Set(templateNewsletterIssues.map((post) => post.slug)).size,
    templateNewsletterIssues.length,
  );
});
