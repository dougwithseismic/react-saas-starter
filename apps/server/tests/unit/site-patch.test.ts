import assert from "node:assert/strict";
import test from "node:test";
import type { PageContent } from "@repo/contracts";
import {
  describeSitePatch,
  type PatchAction,
  pageFingerprint,
  planSitePatch,
  type StoredPage,
  type TemplatePageRow,
  templateRows,
  withNewSections,
} from "../../src/modules/pages/template-patch.js";
import templateVersions from "../../src/modules/pages/template-versions.json" with {
  type: "json",
};

type Node = {
  type: { resolvedName: string };
  props: Record<string, unknown>;
  nodes: string[];
  parent?: string;
};

const rows = templateRows();
const row = (slug: string) => {
  const found = rows.find((page) => page.slug === slug);
  if (!found) throw new Error(`No template page ${slug}`);
  return found;
};
const nodesOf = (content: unknown) => content as Record<string, Node>;
const blocks = (content: unknown) =>
  (nodesOf(content).ROOT?.nodes ?? []).map(
    (id) => nodesOf(content)[id]?.type.resolvedName,
  );
/** Each top-level section by its block, and its clip or anchor when it has one. */
const sections = (content: unknown) =>
  (nodesOf(content).ROOT?.nodes ?? []).map((id) => {
    const node = nodesOf(content)[id];
    const about = node?.props.demo || node?.props.anchor;
    return about && node?.type.resolvedName.startsWith("Feature")
      ? `${node.type.resolvedName}:${about}`
      : node?.type.resolvedName;
  });

/** A copy of the tree with the first `block`'s title changed, as an owner's edit. */
function retitle(content: PageContent, block: string, title: string) {
  const copy = structuredClone(content) as Record<string, Node>;
  const node = Object.values(copy).find(
    (each) => each.type.resolvedName === block,
  ) as Node;
  node.props.title = title;
  return copy as PageContent;
}

/** The template page without its feature sections: as an older release wrote it. */
function withoutClips(page: TemplatePageRow): TemplatePageRow {
  const content = structuredClone(page.content) as Record<string, Node>;
  const root = content.ROOT as Node;
  root.nodes = root.nodes.filter((id) => {
    const name = content[id]?.type.resolvedName ?? "";
    if (!name.startsWith("Feature")) return true;
    delete content[id];
    return false;
  });
  return { ...page, content: content as PageContent };
}

const storedFrom = (
  page: TemplatePageRow,
  change: Partial<StoredPage> = {},
): StoredPage => {
  const snapshot = {
    title: page.title,
    description: page.description,
    content: page.content,
  };
  return {
    id: `id-${page.slug}`,
    slug: page.slug,
    ...structuredClone(snapshot),
    published: structuredClone(snapshot),
    busy: [],
    ...change,
  };
};

const plan = (
  stored: StoredPage[],
  known: Record<string, string[]> = {},
  template = rows,
) =>
  new Map(
    planSitePatch({ template, stored, known, installed: true }).map(
      (action) => [action.slug, action],
    ),
  );

test("every template page is valid, and the fingerprints on record are from the template's history", () => {
  assert.ok(rows.length > 30);
  const versions = templateVersions.versions as Record<string, string[]>;
  assert.ok(templateVersions.commits > 50);
  for (const prints of Object.values(versions))
    for (const print of prints) assert.match(print, /^[0-9a-f]{16}$/);
  // Most pages have had a version before this one.
  const recorded = rows.filter((page) => versions[page.slug]?.length);
  assert.ok(recorded.length > rows.length / 2);
});

test("a fingerprint ignores key order, as jsonb doesn't keep it", () => {
  const page = row("pricing");
  const reordered = Object.fromEntries(Object.entries(page.content).reverse());
  assert.equal(
    pageFingerprint({ ...page, content: reordered }),
    pageFingerprint(page),
  );
  assert.notEqual(
    pageFingerprint({ ...page, title: `${page.title}!` }),
    pageFingerprint(page),
  );
});

test("a missing page is added and a current one left as it is", () => {
  const actions = plan(
    rows
      .filter((page) => page.slug !== "partners")
      .map((page) => storedFrom(page)),
  );
  assert.equal(actions.get("partners")?.kind, "add");
  assert.equal(actions.get("pricing")?.kind, "current");
  assert.equal(actions.get("home")?.kind, "current");
});

test("a page as an older template left it is replaced", () => {
  const old = withoutClips(row("integrations/stripe"));
  const stored = storedFrom(old);
  const actions = plan([stored], {
    "integrations/stripe": [pageFingerprint(old)],
  });
  assert.deepEqual(actions.get("integrations/stripe"), {
    kind: "replace",
    slug: "integrations/stripe",
    id: stored.id,
  });
});

test("an edited page gets the new sections in its draft, beside where the template has them", () => {
  const old = withoutClips(row("integrations/stripe"));
  const stored = storedFrom(old);
  const edited = nodesOf(stored.content);
  const hero = Object.values(edited).find(
    (node) => node.type.resolvedName === "SolutionHero",
  ) as Node;
  hero.props.title = "Our own words";
  stored.published = structuredClone({
    title: stored.title,
    description: stored.description,
    content: stored.content,
  });
  const action = plan([stored], {
    "integrations/stripe": [pageFingerprint(old)],
  }).get("integrations/stripe") as Extract<PatchAction, { kind: "draft" }>;
  assert.equal(action.kind, "draft");
  assert.deepEqual(action.added, ["FeatureClip (billing clip)"]);
  // Under the hero, as in the template, with the owner's words kept.
  assert.deepEqual(
    blocks(action.content),
    blocks(row("integrations/stripe").content),
  );
  const draft = nodesOf(action.content);
  assert.ok(
    Object.values(draft).some((node) => node.props?.title === "Our own words"),
  );
  // The stored page itself isn't changed.
  assert.ok(!blocks(stored.content).includes("FeatureClip"));
});

test("an edited home page gains the three bands, after the hero", () => {
  const home = row("home");
  const old = withoutClips(home);
  const stored = storedFrom(old, { title: "My home" });
  stored.published = {
    title: "My home",
    description: stored.description,
    content: structuredClone(stored.content),
  };
  const action = plan([stored]).get("home") as Extract<
    PatchAction,
    { kind: "draft" }
  >;
  assert.equal(action.kind, "draft");
  assert.deepEqual(action.added, [
    "Build features",
    "Grow features",
    "Run features",
  ]);
  // In the template's order, build, grow, run, between the hero and what
  // followed it.
  assert.deepEqual(sections(action.content), sections(home.content));
  assert.deepEqual(sections(action.content).slice(0, 5), [
    "HomeHero",
    "FeatureBand:build",
    "FeatureBand:grow",
    "FeatureBand:run",
    "ProcessSteps",
  ]);
  // Each added node is the template's, under the page, with a fresh id.
  const ids = nodesOf(action.content).ROOT?.nodes ?? [];
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids)
    assert.equal(nodesOf(action.content)[id]?.parent, "ROOT");
});

test("a page that already has a section isn't given it twice", () => {
  const page = row("integrations/stripe");
  assert.equal(withNewSections(page.content, page.content), null);
});

test("pages with unpublished changes, other work on them or no published copy are left alone", () => {
  const old = withoutClips(row("integrations/stripe"));
  const known = { "integrations/stripe": [pageFingerprint(old)] };
  const draft = storedFrom(old, { description: "Changed in the draft" });
  assert.deepEqual(plan([draft], known).get("integrations/stripe"), {
    kind: "leave",
    slug: "integrations/stripe",
    reason: "it has unpublished changes",
  });
  const busy = storedFrom(old, {
    busy: ["a test is running on it", "it has translations"],
  });
  assert.deepEqual(plan([busy], known).get("integrations/stripe"), {
    kind: "leave",
    slug: "integrations/stripe",
    reason: "a test is running on it; it has translations",
  });
  const unpublished = storedFrom(old, { published: null });
  assert.equal(
    plan([unpublished], known).get("integrations/stripe")?.kind,
    "leave",
  );
});

test("an edited page with nothing new is left and said so", () => {
  const page = row("about");
  const stored = storedFrom(page, { title: "About us" });
  stored.published = {
    title: "About us",
    description: stored.description,
    content: stored.content,
  };
  const action = plan([stored]).get("about");
  assert.equal(action?.kind, "leave");
});

test("the report names each page and what happens to it", () => {
  const old = withoutClips(row("integrations/stripe"));
  const actions = planSitePatch({
    template: [row("integrations/stripe"), row("partners"), row("pricing")],
    stored: [storedFrom(old), storedFrom(row("pricing"))],
    known: { "integrations/stripe": [pageFingerprint(old)] },
    installed: true,
  });
  const dry = describeSitePatch(actions, { apply: false });
  assert.match(dry, /dry run/);
  assert.match(dry, /1 to add, 1 to replace/);
  assert.match(dry, /add\s+\/partners/);
  assert.match(dry, /replace\s+\/integrations\/stripe/);
  assert.match(dry, /--apply/);
  assert.doesNotMatch(describeSitePatch(actions, { apply: true }), /dry run/);
});

test("the features page gains its clip and three groups in the template's order", () => {
  const page = row("features");
  const old = withoutClips(page);
  const next = withNewSections(
    // An owner's words in the hero, so it's matched by its layer name.
    retitle(old.content, "Section", "Everything we do"),
    page.content,
  );
  assert.ok(next);
  assert.deepEqual(sections(next.content), sections(page.content));
  assert.deepEqual(sections(next.content).slice(0, 5), [
    "Section",
    "FeatureClip:montage",
    "FeatureSections:build",
    "FeatureSections:grow",
    "FeatureSections:run",
  ]);
  assert.deepEqual(next.keys, [
    "FeatureClip:montage:",
    "FeatureSections::build",
    "FeatureSections::grow",
    "FeatureSections::run",
  ]);
});

test("new sections find their place when the page's ids aren't the template's", () => {
  const home = row("home");
  const old = withoutClips(home).content as Record<string, Node>;
  // Every id renamed, as a page built in the editor has.
  const renamed: Record<string, Node> = {};
  const name = (id: string) => (id === "ROOT" ? id : `own-${id}`);
  for (const [id, node] of Object.entries(old))
    renamed[name(id)] = {
      ...node,
      nodes: node.nodes.map(name),
      parent: node.parent ? name(node.parent) : node.parent,
    };
  const next = withNewSections(renamed as PageContent, home.content);
  assert.ok(next);
  assert.deepEqual(sections(next.content), sections(home.content));
});

test("a page with none of the sections before them still takes them in order", () => {
  const home = row("home");
  const bare = structuredClone(home.content) as Record<string, Node>;
  const root = bare.ROOT as Node;
  // Only the testimonials are left: the bands go before them, in order.
  root.nodes = root.nodes.filter(
    (id) => bare[id]?.type.resolvedName === "Testimonials",
  );
  const next = withNewSections(bare as PageContent, home.content);
  assert.ok(next);
  assert.deepEqual(sections(next.content), [
    "FeatureBand:build",
    "FeatureBand:grow",
    "FeatureBand:run",
    "Testimonials",
  ]);
});

test("a page a person published an older template copy of is left, not replaced again", () => {
  const old = withoutClips(row("integrations/stripe"));
  const known = { "integrations/stripe": [pageFingerprint(old)] };
  const restored = storedFrom(old, { publishedByPerson: true });
  const action = plan([restored], known).get("integrations/stripe");
  assert.equal(action?.kind, "leave");
  assert.match(
    (action as Extract<PatchAction, { kind: "leave" }>).reason,
    /a person published/,
  );
  // Published by people, but edited: still offered the new sections.
  const edited = storedFrom(withoutClips(row("home")), {
    title: "My home",
    publishedByPerson: true,
  });
  edited.published = {
    title: "My home",
    description: edited.description,
    content: structuredClone(edited.content),
  };
  assert.equal(plan([edited]).get("home")?.kind, "draft");
});

test("a missing page the site renamed, deleted or skipped isn't added back", () => {
  const stored = rows
    .filter(
      (page) =>
        !["partners", "pricing", "about", "contact"].includes(page.slug),
    )
    .map((page) => storedFrom(page));
  const actions = new Map(
    planSitePatch({
      template: rows,
      stored: [...stored, storedFrom(row("contact"))],
      known: {},
      installed: true,
      gone: { redirected: ["partners"], earlier: ["pricing"] },
      skip: ["about", "contact"],
    }).map((action) => [action.slug, action]),
  );
  const reason = (slug: string) =>
    (actions.get(slug) as Extract<PatchAction, { kind: "leave" }>).reason;
  assert.match(reason("partners"), /redirects to another page/);
  assert.match(reason("pricing"), /earlier release/);
  assert.equal(reason("about"), "skipped with --skip");
  // A page that's there is skipped too, whatever it'd have had.
  assert.equal(reason("contact"), "skipped with --skip");
  assert.equal(actions.get("home")?.kind, "current");
});

test("a site the template was never installed on gets every page, as it has deleted none", () => {
  const earlier = templateVersions.earlier as string[];
  const actions = planSitePatch({
    template: rows,
    stored: [],
    known: templateVersions.versions as Record<string, string[]>,
    installed: false,
    gone: { earlier },
  });
  assert.equal(actions.length, rows.length);
  for (const action of actions) assert.equal(action.kind, "add", action.slug);
  const report = describeSitePatch(actions, {
    apply: true,
    installed: false,
    answers: ["one", "two"],
  });
  assert.match(report, new RegExp(`${rows.length} to add`));
  assert.match(report, /never installed here/);
  assert.match(report, /2 answers added/);
  // An installed site's report says nothing of it.
  assert.doesNotMatch(
    describeSitePatch(actions, { apply: true }),
    /never installed/,
  );
});

test("on a site the template was never on, a renamed or skipped page still stays out", () => {
  // A person's own /pricing at a template address, never installed.
  const own = storedFrom(row("pricing"), { title: "Our prices" });
  own.published = {
    title: "Our prices",
    description: own.description,
    content: own.content,
  };
  const actions = new Map(
    planSitePatch({
      template: rows,
      stored: [own],
      known: {},
      installed: false,
      gone: { redirected: ["partners"], earlier: ["about", "pricing"] },
      skip: ["contact"],
    }).map((action) => [action.slug, action]),
  );
  const reason = (slug: string) =>
    (actions.get(slug) as Extract<PatchAction, { kind: "leave" }>).reason;
  assert.match(reason("partners"), /redirects to another page/);
  assert.equal(reason("contact"), "skipped with --skip");
  // An earlier release had it, but the template never came: added.
  assert.equal(actions.get("about")?.kind, "add");
  // Their own page is theirs: never replaced, only offered new sections.
  assert.notEqual(actions.get("pricing")?.kind, "replace");
  assert.notEqual(actions.get("pricing")?.kind, "add");
});

test("a page named with --replace is made the template's again, over its edits", () => {
  const home = row("home");
  // Edited and published, then changed again in the draft.
  const edited = storedFrom(home, { title: "Our own words" });
  edited.published = {
    title: "Published words",
    description: edited.description,
    content: edited.content,
  };
  const pricing = row("pricing");
  const busy = storedFrom(pricing, {
    title: "Plans",
    busy: ["a test is running on it"],
  });
  const about = row("about");
  const unpublished = storedFrom(about, { title: "Draft", published: null });
  const actions = new Map(
    planSitePatch({
      template: [home, pricing, about, row("partners"), row("contact")],
      stored: [edited, busy, unpublished, storedFrom(row("contact"))],
      known: {},
      installed: true,
      gone: { redirected: ["partners"] },
      replace: ["home", "pricing", "about", "partners", "contact"],
    }).map((action) => [action.slug, action]),
  );
  assert.deepEqual(actions.get("home"), {
    kind: "replace",
    slug: "home",
    id: "id-home",
    forced: true,
  });
  // Other work on a page, or no published copy, still keeps it out.
  assert.equal(actions.get("pricing")?.kind, "leave");
  assert.equal(actions.get("about")?.kind, "leave");
  // A missing page comes back even though its address was redirected.
  assert.equal(actions.get("partners")?.kind, "add");
  // A page that's already the template's needs nothing.
  assert.equal(actions.get("contact")?.kind, "current");
  const report = describeSitePatch([...actions.values()], { apply: false });
  assert.match(report, /replace\s+\/: named with --replace/);
});

test("every released slug is on record, so a deleted page stays deleted", () => {
  const earlier = templateVersions.earlier as string[];
  assert.ok(Array.isArray(earlier));
  for (const slug of earlier) assert.equal(typeof slug, "string");
  assert.ok(earlier.includes("pricing"));
  assert.ok(earlier.includes("home"));
});

test("a section offered before isn't offered again, so one the owner removed stays gone", () => {
  const page = row("integrations/stripe");
  const old = withoutClips(page);
  assert.equal(
    withNewSections(old.content, page.content, ["FeatureClip:billing:"]),
    null,
  );
  const stored = storedFrom(old, {
    title: "Stripe, our way",
    offered: ["FeatureClip:billing:"],
  });
  stored.published = {
    title: "Stripe, our way",
    description: stored.description,
    content: structuredClone(stored.content),
  };
  const action = plan([stored]).get("integrations/stripe");
  assert.equal(action?.kind, "leave");
  assert.match(
    (action as Extract<PatchAction, { kind: "leave" }>).reason,
    /offered to it before/,
  );
  // The home page was offered one band: it's given the other two.
  const home = row("home");
  const next = withNewSections(withoutClips(home).content, home.content, [
    "FeatureBand::grow",
  ]);
  assert.deepEqual(next?.added, ["Build features", "Run features"]);
});
