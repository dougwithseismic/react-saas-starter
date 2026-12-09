import assert from "node:assert/strict";
import test from "node:test";
import {
  featureGroupInfo,
  formerFeaturesPage,
  formerHomePage,
  liveGroups,
  type PageContent,
  sampleComponentIds,
  templateComponents,
  templateContent,
  withEachSampleSet,
  withSampleComponents,
} from "@repo/contracts";
import {
  componentFingerprint,
  describeSitePatch,
  type PatchAction,
  pageFingerprint,
  planSitePatch,
  type StoredPage,
  sectionFingerprint,
  sectionWordsKey,
  type TemplatePageRow,
  templatePoint,
  templateRows,
  withNewSections,
  withRefreshedSections,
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
/** Each live group's band or section name, in the catalogue's order. */
const groupNames = liveGroups.map(
  (group) => `${featureGroupInfo[group].name} features`,
);
const row = (slug: string) => {
  const found = rows.find((page) => page.slug === slug);
  if (!found) throw new Error(`No template page ${slug}`);
  return found;
};
/**
 * The home page before the Operator Stack look: a hero with badges and a band
 * per group, as installed sites may still have it. The tests of new bands
 * and new hero words use it; today's home has neither.
 */
const formerHome: TemplatePageRow = {
  slug: formerHomePage.slug,
  title: formerHomePage.title,
  description: formerHomePage.description,
  content: templateContent(formerHomePage, { sampleSections: true }),
};
/**
 * The features page before the Operator Stack look (PRD 133): the tour's
 * clip and a section per group (FeatureSections). Today's page has its
 * groups as FeatureGroup, which an edited page gains the same way.
 */
const formerFeatures: TemplatePageRow = {
  slug: formerFeaturesPage.slug,
  title: formerFeaturesPage.title,
  description: formerFeaturesPage.description,
  content: templateContent(formerFeaturesPage, { sampleSections: true }),
};
/** The template with that home page in place of today's. */
const formerRows = rows.map((page) =>
  page.slug === "home" ? formerHome : page,
);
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

test("a page of the site's own at a template address gets none of the template's sections", () => {
  // An edited copy the template's new sections would be drafted into, at
  // an address the template came to (point 5) after this site's (3).
  const old = withoutClips(row("integrations/stripe"));
  const stored = storedFrom(old, {
    title: "Our own Stripe page",
    published: { ...old, title: "Our own Stripe page" },
  });
  const known = { "integrations/stripe": [pageFingerprint(old)] };
  const since = { "integrations/stripe": 5 };
  const planned = (
    page: StoredPage,
    {
      installed = true,
      reached = 3,
    }: { installed?: boolean; reached?: number } = {},
  ) =>
    planSitePatch({
      template: [row("integrations/stripe")],
      stored: [page],
      known,
      installed,
      gone: { since, reached },
    })[0];
  const own = /a page of the site's own is at this address/;
  // The site made it before the template had the address: its own.
  assert.match(
    (planned({ ...stored, fromTemplate: false }) as { reason: string }).reason,
    own,
  );
  // Its history has the template's copy: the template's, edited.
  assert.equal(planned({ ...stored, fromTemplate: true })?.kind, "draft");
  // A site the template was never installed on has only its own pages.
  assert.match(
    (
      planned({ ...stored, fromTemplate: false }, { installed: false }) as {
        reason: string;
      }
    ).reason,
    own,
  );
  // An address the site's template already had: the template's, as before.
  assert.equal(planned(stored, { reached: 5 })?.kind, "draft");

  // A showcase is the template's by its fixed id: another page at its
  // address is the site's own.
  const showcase = rows.find((page) => page.id);
  assert.ok(showcase);
  const theirs = storedFrom(showcase, {
    id: "their-own",
    title: "Theirs",
    published: { ...showcase, title: "Theirs" },
  });
  const [left] = planSitePatch({
    template: [showcase],
    stored: [theirs],
    known: {},
    installed: true,
  });
  assert.match((left as { reason: string }).reason, own);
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

test("an edited page with a link the site refuses is left, to fix first", () => {
  const old = withoutClips(row("integrations/stripe"));
  const stored = storedFrom(old);
  const edited = nodesOf(stored.content);
  const hero = Object.values(edited).find(
    (node) => node.type.resolvedName === "SolutionHero",
  ) as Node;
  hero.props.title = "Our own words";
  // An Article from before the check, its link split over quoted lines.
  const root = edited.ROOT as Node;
  root.nodes = [...root.nodes, "old-link"];
  edited["old-link"] = {
    type: { resolvedName: "Article" },
    props: { markdown: "> [x](\n> javascript:alert(1))" },
    nodes: [],
    parent: "ROOT",
  };
  stored.published = structuredClone({
    title: stored.title,
    description: stored.description,
    content: stored.content,
  });
  const action = plan([stored], {
    "integrations/stripe": [pageFingerprint(old)],
  }).get("integrations/stripe");
  assert.equal(action?.kind, "leave");
  assert.match(
    (action as Extract<PatchAction, { kind: "leave" }>).reason,
    /a link the site refuses, to fix first\. A link can't go to a javascript: address/,
  );
});

test("an edited home page gains a band per group, after the hero", () => {
  const home = formerHome;
  const old = withoutClips(home);
  const stored = storedFrom(old, { title: "My home" });
  stored.published = {
    title: "My home",
    description: stored.description,
    content: structuredClone(stored.content),
  };
  const action = plan([stored], {}, formerRows).get("home") as Extract<
    PatchAction,
    { kind: "draft" }
  >;
  assert.equal(action.kind, "draft");
  assert.deepEqual(action.added, groupNames);
  // In the template's order (build, grow, sell, teach, run), between the
  // hero and what followed it, around the shop and the course the home
  // page shows under Sell and Teach (PRD 106).
  assert.deepEqual(sections(action.content), sections(home.content));
  const bands = sections(action.content).filter(
    (name) =>
      name === "HomeHero" ||
      name === "ProcessSteps" ||
      name?.startsWith("FeatureBand:"),
  );
  assert.deepEqual(bands.slice(0, liveGroups.length + 2), [
    "HomeHero",
    ...liveGroups.map((group) => `FeatureBand:${group}`),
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

test("the features page gains its clip and every group in the template's order", () => {
  const page = formerFeatures;
  const old = withoutClips(page);
  const next = withNewSections(
    // An owner's words in the hero, so it's matched by its layer name.
    retitle(old.content, "Section", "Everything we do"),
    page.content,
  );
  assert.ok(next);
  assert.deepEqual(sections(next.content), sections(page.content));
  assert.deepEqual(sections(next.content).slice(0, liveGroups.length + 2), [
    "Section",
    "FeatureClip:montage",
    ...liveGroups.map((group) => `FeatureSections:${group}`),
  ]);
  assert.deepEqual(next.keys, [
    "FeatureClip:montage:",
    ...liveGroups.map((group) => `FeatureSections::${group}`),
  ]);
});

/**
 * The page as the release before Sell and Teach left it: those groups'
 * sections gone, the store's card under Run, the newsletter's, members-only
 * content's and product feeds' under Grow, and no courses.
 */
function beforeSellAndTeach(page: TemplatePageRow, block: string) {
  const content = structuredClone(page.content) as Record<string, Node>;
  const root = content.ROOT as Node;
  const section = (anchor: string) =>
    Object.values(content).find(
      (node) =>
        node.type.resolvedName === block && node.props.anchor === anchor,
    ) as Node;
  const cards = (node: Node) => node.props.items as { demo: string }[];
  for (const anchor of ["sell", "teach"]) {
    const node = section(anchor);
    // Courses, the community, members' home and events, new, arrive with
    // Teach.
    for (const card of cards(node))
      if (
        !["courses", "community", "members-home", "events"].includes(card.demo)
      )
        cards(section(card.demo === "store" ? "run" : "grow")).push(card);
    const id = root.nodes.find((each) => content[each] === node) as string;
    root.nodes = root.nodes.filter((each) => each !== id);
    delete content[id];
  }
  return content as PageContent;
}

/** Every clip's card on a page, counted across the block's sections. */
const cardCounts = (content: PageContent, block: string) => {
  const counts = new Map<string, number>();
  for (const node of Object.values(nodesOf(content)))
    if (node.type.resolvedName === block)
      for (const card of node.props.items as { demo: string }[])
        counts.set(card.demo, (counts.get(card.demo) ?? 0) + 1);
  return counts;
};

test("a feature that moved group leaves its old group's section in the same draft", () => {
  for (const [slug, block] of [
    ["features", "FeatureSections"],
    ["home", "FeatureBand"],
  ] as const) {
    const page = slug === "home" ? formerHome : formerFeatures;
    const next = withNewSections(beforeSellAndTeach(page, block), page.content);
    assert.ok(next, slug);
    assert.ok(next.added.includes("Sell features"), slug);
    assert.ok(next.added.includes("Teach and community features"), slug);
    // Each feature once, so each anchor once on /features.
    const counts = cardCounts(next.content, block);
    assert.deepEqual(
      [...counts].filter(([, count]) => count > 1),
      [],
      slug,
    );
    // Courses, the community and members' home arrive with Teach: the
    // template's cards, each once.
    assert.deepEqual(
      [...counts].sort(),
      [...cardCounts(page.content, block)].sort(),
      slug,
    );
    assert.ok(next.moved.includes("Store from Run features to Sell features"));
    assert.ok(
      next.moved.includes(
        "Newsletter from Grow features to Teach and community features",
      ),
    );
    assert.equal(next.moved.length, 4, slug);
    assert.deepEqual(next.kept, [], slug);
  }
});

test("a moved feature's card a person edited stays, and the report says so", () => {
  const page = formerFeatures;
  const old = beforeSellAndTeach(page, "FeatureSections");
  const grow = Object.values(nodesOf(old)).find(
    (node) => node.props.anchor === "grow",
  ) as Node;
  const card = (grow.props.items as { demo: string; text: string }[]).find(
    (each) => each.demo === "newsletter",
  );
  assert.ok(card);
  card.text = "Our weekly letter, written by hand.";
  const stored = storedFrom(page, { content: old });
  stored.published = {
    title: stored.title,
    description: stored.description,
    content: structuredClone(old),
  };
  const actions = planSitePatch({
    template: [page],
    stored: [stored],
    known: {},
    installed: true,
  });
  const action = actions[0] as Extract<PatchAction, { kind: "draft" }>;
  assert.equal(action.kind, "draft");
  assert.deepEqual(action.kept, ["Newsletter in Grow features"]);
  assert.equal(
    cardCounts(action.content, "FeatureSections").get("newsletter"),
    2,
  );
  assert.equal(cardCounts(action.content, "FeatureSections").get("store"), 1);
  const report = describeSitePatch(actions, { apply: false });
  assert.match(report, /moves .*Store from Run features to Sell features/);
  assert.match(
    report,
    /leaves the edited cards for Newsletter in Grow features/,
  );
});

test("an edited features page gets a new group's section in its draft, in the template's place", () => {
  const page = row("features");
  const content = structuredClone(page.content) as Record<string, Node>;
  const root = content.ROOT as Node;
  // As the release before Teach left it, with an owner's words in the hero.
  const teach = root.nodes.find(
    (id) =>
      content[id]?.type.resolvedName === "FeatureGroup" &&
      content[id]?.props.anchor === "teach",
  ) as string;
  root.nodes = root.nodes.filter((id) => id !== teach);
  delete content[teach];
  const old = retitle(content as PageContent, "PhotoHero", "All of it");
  const stored = storedFrom(page, { content: old });
  stored.published = {
    title: stored.title,
    description: stored.description,
    content: structuredClone(old),
  };
  const action = plan([stored], {}, [page]).get("features");
  assert.equal(action?.kind, "draft");
  const draft = action as Extract<PatchAction, { kind: "draft" }>;
  assert.deepEqual(draft.added, ["Teach and community features"]);
  assert.deepEqual(draft.keys, ["FeatureGroup::teach"]);
  assert.deepEqual(sections(draft.content), sections(page.content));
  // Offered once: a group the owner removed again stays gone.
  assert.equal(
    withNewSections(old, page.content, ["FeatureGroup::teach"]),
    null,
  );
});

test("a feature that moved group leaves its old group's card on today's features page too", () => {
  const page = row("features");
  const next = withNewSections(
    beforeSellAndTeach(page, "FeatureGroup"),
    page.content,
  );
  assert.ok(next);
  assert.deepEqual(next.added, [
    "Sell features",
    "Teach and community features",
  ]);
  assert.deepEqual(
    [...cardCounts(next.content, "FeatureGroup")].sort(),
    [...cardCounts(page.content, "FeatureGroup")].sort(),
  );
  assert.ok(next.moved.includes("Store from Run features to Sell features"));
  assert.equal(next.moved.length, 4);
  assert.deepEqual(next.kept, []);
});

test("a features page with its groups in the former look isn't given them again in today's", () => {
  // An edited copy of the page before the Operator Stack look, under
  // today's template: its groups are FeatureSections, the template's are
  // FeatureGroup, the same groups at the same anchors.
  const old = retitle(formerFeatures.content, "Section", "Everything we do");
  assert.equal(withNewSections(old, row("features").content), null);
});

test("new sections find their place when the page's ids aren't the template's", () => {
  const home = formerHome;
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
  const home = formerHome;
  const bare = structuredClone(home.content) as Record<string, Node>;
  const root = bare.ROOT as Node;
  // Only the testimonials are left: the bands go before them, in order.
  root.nodes = root.nodes.filter(
    (id) => bare[id]?.type.resolvedName === "Testimonials",
  );
  const next = withNewSections(bare as PageContent, home.content);
  assert.ok(next);
  assert.deepEqual(sections(next.content), [
    ...liveGroups.map((group) => `FeatureBand:${group}`),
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
  const edited = storedFrom(withoutClips(formerHome), {
    title: "My home",
    publishedByPerson: true,
  });
  edited.published = {
    title: "My home",
    description: edited.description,
    content: structuredClone(edited.content),
  };
  assert.equal(plan([edited], {}, formerRows).get("home")?.kind, "draft");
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

test("each template page and fingerprint on record has the point it came in at", () => {
  const since = templateVersions.since as Record<string, number>;
  const points = templateVersions.points as Record<
    string,
    Record<string, number>
  >;
  const versions = templateVersions.versions as Record<string, string[]>;
  assert.equal(templatePoint, templateVersions.point);
  assert.ok(templatePoint > 10);
  for (const [slug, at] of Object.entries(points)) {
    const firsts = Object.values(at);
    // A slug came in with its first fingerprint, and nothing after now.
    assert.equal(since[slug], Math.min(...firsts), slug);
    for (const [print, point] of Object.entries(at)) {
      assert.ok(versions[slug]?.includes(print), `${slug} ${print}`);
      assert.ok(point >= 1 && point <= templatePoint, `${slug} ${print}`);
    }
  }
  // Every page of this template is on record at this point or before.
  for (const page of rows)
    assert.ok(
      (points[page.slug]?.[pageFingerprint(page)] ?? Infinity) <= templatePoint,
      page.slug,
    );
  // Released slugs came in at a released point.
  for (const slug of templateVersions.earlier)
    assert.ok((since[slug] ?? 0) <= templatePoint, slug);
});

test("a site installed from an older release gets the pages later releases added, and keeps the ones it deleted", () => {
  // Point 1 had home, pricing and features; point 2 added about; point 3
  // (this release) added contact. The site has point 1's template, and
  // deleted features.
  const template = ["home", "pricing", "features", "about", "contact"].map(row);
  const actions = planSitePatch({
    template,
    stored: [storedFrom(row("home")), storedFrom(row("pricing"))],
    known: {},
    installed: true,
    gone: {
      earlier: ["home", "pricing", "features", "about", "contact"],
      since: { home: 1, pricing: 1, features: 1, about: 2, contact: 3 },
      reached: 1,
    },
  });
  const by = new Map(actions.map((action) => [action.slug, action]));
  assert.deepEqual(by.get("about"), {
    kind: "add",
    slug: "about",
    later: true,
  });
  assert.deepEqual(by.get("contact"), {
    kind: "add",
    slug: "contact",
    later: true,
  });
  assert.deepEqual(by.get("features"), {
    kind: "leave",
    slug: "features",
    reason: "it's missing, and this site's template had it, so it was deleted",
  });
  const report = describeSitePatch(actions, { apply: false, reached: 1 });
  assert.match(report, /2 to add/);
  assert.match(
    report,
    new RegExp(
      `up to point 1 of its history \\(this release is point ${templatePoint}\\)`,
    ),
  );
  assert.match(report, /add {6}\/about: new since this site's template/);
  // Once the site has point 2's template, about was there: deleted.
  const later = planSitePatch({
    template,
    stored: [],
    known: {},
    installed: true,
    gone: {
      earlier: ["about", "contact"],
      since: { about: 2, contact: 3 },
      reached: 2,
    },
  });
  assert.equal(later.find((action) => action.slug === "about")?.kind, "leave");
  assert.equal(later.find((action) => action.slug === "contact")?.kind, "add");
});

test("a later page whose address the audit log shows deleted stays out, and with no point nothing earlier comes back", () => {
  const template = [row("about"), row("contact")];
  const gone = {
    earlier: ["about", "contact"],
    since: { about: 2, contact: 3 },
  };
  const deleted = planSitePatch({
    template,
    stored: [],
    known: {},
    installed: true,
    gone: { ...gone, reached: 1, deleted: ["contact"] },
  });
  assert.equal(deleted[0]?.kind, "add");
  assert.deepEqual(deleted[1], {
    kind: "leave",
    slug: "contact",
    reason: "it's missing, and the audit log shows its page was deleted",
  });
  // Nothing tells which template the site has: as before, deleted.
  const unknown = planSitePatch({
    template,
    stored: [],
    known: {},
    installed: true,
    gone: { ...gone, reached: null },
  });
  for (const action of unknown) assert.equal(action.kind, "leave");
  assert.match(
    describeSitePatch(unknown, { apply: false, reached: null }),
    /Nothing here says which release this site's template is from/,
  );
  // On a site the template never was on, neither counts.
  const fresh = planSitePatch({
    template,
    stored: [],
    known: {},
    installed: false,
    gone: { ...gone, reached: null, deleted: ["contact"] },
  });
  for (const action of fresh) assert.equal(action.kind, "add");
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
  // The home page was offered one band: it's given the others.
  const home = formerHome;
  const next = withNewSections(withoutClips(home).content, home.content, [
    "FeatureBand::grow",
  ]);
  assert.deepEqual(
    next?.added,
    groupNames.filter((name) => name !== "Grow features"),
  );
});

// The about page holds all four sample components' instances (PRD 78,
// parts A2 and B3). Written with any set of them as instances (one was
// missing, or an admin changed one, so the run drew it as layers), it's up
// to date, and every set is on record at this point, so at the next one
// none reads as edited.
test("the about page with any set of the sample components is the template's, and each set is on record", () => {
  const about = row("about");
  const sets = withEachSampleSet(about.content);
  assert.equal(sets.length, 2 ** 4);
  assert.equal(sets[0], about.content);
  const prints = sets.map((content) => pageFingerprint({ ...about, content }));
  assert.equal(new Set(prints).size, 2 ** 4);
  const points = templateVersions.points as Record<
    string,
    Record<string, number>
  >;
  // All at the point the about page last changed, which later points
  // leave as it was.
  const recorded = points.about?.[prints[0] ?? ""];
  assert.ok(recorded && recorded <= templatePoint, "the about page's point");
  for (const print of prints)
    assert.equal(points.about?.[print], recorded, print);
  // Pages without instances have one set: their own content.
  assert.deepEqual(withEachSampleSet(row("legal/terms").content), [
    row("legal/terms").content,
  ]);

  const alike = prints;
  // This run draws the Feature card as layers (an admin changed it); the
  // stored about still has its instances: up to date, not replaced.
  const run: TemplatePageRow = {
    ...about,
    content: withSampleComponents(
      about.content,
      new Set([sampleComponentIds.statCard]),
    ),
    alike,
  };
  const stored = storedFrom(about);
  assert.equal(
    plan([stored], { about: prints }, [run]).get("about")?.kind,
    "current",
  );
  // Without the other sets, the same page would be replaced: what `alike`
  // is for.
  assert.equal(
    plan([stored], { about: prints }, [{ ...run, alike: undefined }]).get(
      "about",
    )?.kind,
    "replace",
  );
  // Written with no samples (the site had none), then the site gains them:
  // still the template's.
  const plain = storedFrom({ ...about, content: sets.at(-1) as PageContent });
  assert.equal(
    plan([plain], {}, [{ ...about, alike }]).get("about")?.kind,
    "current",
  );
  // A newer template replaces any of them, as each is on record.
  const newer: TemplatePageRow = {
    ...about,
    title: `${about.title} (newer)`,
    alike: [],
  };
  for (const content of sets)
    assert.equal(
      plan(
        [storedFrom({ ...about, content })],
        templateVersions.versions as Record<string, string[]>,
        [newer],
      ).get("about")?.kind,
      "replace",
    );
  // And an edit to one is still an edit.
  const edited = storedFrom({ ...about, title: "Our story" });
  assert.notEqual(
    plan([edited], { about: prints }, [{ ...about, alike }]).get("about")?.kind,
    "current",
  );
});

test("each sample component's fingerprint is on record", () => {
  const recorded = (
    templateVersions as unknown as { components: Record<string, string[]> }
  ).components;
  for (const { id, data } of templateComponents)
    assert.ok(recorded[id]?.includes(componentFingerprint(data)), id);
});

/** The home page as a release with other hero words wrote it, and that hero's print. */
function olderHero(title: string) {
  const home = formerHome;
  const content = structuredClone(home.content) as Record<string, Node>;
  const hero = Object.values(content).find(
    (node) => node.type.resolvedName === "HomeHero",
  ) as Node;
  hero.props = { ...hero.props, title };
  return {
    page: { ...home, content: content as PageContent },
    print: sectionFingerprint(hero),
  };
}

/** The stored page with a person's title on it, draft and published: edited. */
const edited = (page: TemplatePageRow, title: string) => {
  const stored = storedFrom(page, { title });
  stored.published = {
    title,
    description: stored.description,
    content: structuredClone(stored.content),
  };
  return stored;
};

const heroOf = (content: unknown) =>
  Object.values(nodesOf(content)).find(
    (node) => node.type?.resolvedName === "HomeHero",
  );

test("every released home hero is on record, so an edited home's hero can get new words", () => {
  const recorded = (
    templateVersions as unknown as { sections: Record<string, string[]> }
  ).sections;
  // The home page opens with the photo hero now (2026-12-05), so the
  // released HomeHero copies stay on record for the homes that still have
  // one; the former hero's counts have moved on since the last of them.
  assert.ok((recorded.HomeHero?.length ?? 0) > 1);
  for (const print of recorded.HomeHero ?? [])
    assert.match(print, /^[0-9a-f]{16}$/);
});

test("an edited home whose hero a release wrote gets the template's new words in its draft (PRD 115)", () => {
  const home = formerHome;
  const older = olderHero("Words an older release had");
  const stored = edited(older.page, "Our home");
  const action = planSitePatch({
    template: [home],
    stored: [stored],
    known: {},
    installed: true,
    sections: { HomeHero: [older.print] },
  })[0] as Extract<PatchAction, { kind: "draft" }>;
  assert.equal(action.kind, "draft");
  assert.deepEqual(action.added, []);
  assert.deepEqual(action.refreshed, ["HomeHero"]);
  assert.deepEqual(action.keys, [
    sectionWordsKey(heroOf(home.content) as Node),
  ]);
  assert.match(action.keys[0] ?? "", /^HomeHero:words:[0-9a-f]{16}$/);
  // The hero is the template's now; everything else is the page's own.
  assert.deepEqual(heroOf(action.content)?.props, heroOf(home.content)?.props);
  assert.deepEqual(sections(action.content), sections(stored.content));
  const report = describeSitePatch([action], { apply: false });
  assert.match(report, /draft {4}\/: gives HomeHero the template's new words/);

  // With new sections too, one draft has both.
  const both = planSitePatch({
    template: [home],
    stored: [edited(withoutClips(older.page), "Our home")],
    known: {},
    installed: true,
    sections: { HomeHero: [older.print] },
  })[0] as Extract<PatchAction, { kind: "draft" }>;
  assert.equal(both.kind, "draft");
  assert.deepEqual(both.added, groupNames);
  assert.deepEqual(both.refreshed, ["HomeHero"]);
  assert.equal(both.keys.length, groupNames.length + 1);
  assert.match(
    describeSitePatch([both], { apply: false }),
    /adds .+ and gives HomeHero the template's new words/,
  );
});

test("a hero a person rewrote keeps its words, and new words offered before aren't offered again", () => {
  const home = formerHome;
  const older = olderHero("Words an older release had");
  const theirs = olderHero("Words the owner wrote");
  const rewritten = planSitePatch({
    template: [home],
    stored: [edited(theirs.page, "Our home")],
    known: {},
    installed: true,
    sections: { HomeHero: [older.print] },
  })[0];
  assert.equal(rewritten?.kind, "leave");
  assert.match(
    rewritten?.kind === "leave" ? rewritten.reason : "",
    /a person rewrote its HomeHero/,
  );

  const key = sectionWordsKey(heroOf(home.content) as Node);
  const offered = planSitePatch({
    template: [home],
    stored: [edited(older.page, "Our home")].map((page) => ({
      ...page,
      offered: [key],
    })),
    known: {},
    installed: true,
    sections: { HomeHero: [older.print] },
  })[0];
  assert.deepEqual(offered, {
    kind: "leave",
    slug: "home",
    reason:
      "it's been edited, and the template's new sections were offered to it before",
  });

  // A hero that's the template's already needs nothing.
  assert.deepEqual(
    withRefreshedSections(home.content, home.content, {
      HomeHero: [older.print],
    }).refreshed,
    [],
  );
});

/** The home page as the next release would have it: one more feature live, so the hero counts one more. */
function oneMoreFeature(page: TemplatePageRow): TemplatePageRow {
  const content = structuredClone(page.content) as Record<string, Node>;
  const hero = heroOf(content) as Node;
  const stats = hero.props.stats as { value: string; label: string }[];
  hero.props = {
    ...hero.props,
    stats: stats.map((stat) =>
      stat.label === "Features"
        ? { ...stat, value: String(Number(stat.value) + 1) }
        : stat,
    ),
  };
  return { ...page, content: content as PageContent };
}

test("new hero words turned down aren't offered again when a later release only recounts the hero", () => {
  const home = formerHome;
  const older = olderHero("Words an older release had");
  // This release offered its words, and the owner discarded the draft.
  const offeredNow = planSitePatch({
    template: [home],
    stored: [edited(older.page, "Our home")],
    known: {},
    installed: true,
    sections: { HomeHero: [older.print] },
  })[0] as Extract<PatchAction, { kind: "draft" }>;
  assert.equal(offeredNow.kind, "draft");
  const turnedDown = offeredNow.keys;
  // The next release counts one more live feature, with the same words.
  const next = oneMoreFeature(home);
  assert.notEqual(
    sectionFingerprint(heroOf(next.content) as Node),
    sectionFingerprint(heroOf(home.content) as Node),
  );
  assert.deepEqual([sectionWordsKey(heroOf(next.content) as Node)], turnedDown);
  const again = planSitePatch({
    template: [next],
    stored: [{ ...edited(older.page, "Our home"), offered: turnedDown }],
    known: {},
    installed: true,
    sections: {
      HomeHero: [older.print, sectionFingerprint(heroOf(home.content) as Node)],
    },
  })[0];
  assert.deepEqual(again, {
    kind: "leave",
    slug: "home",
    reason:
      "it's been edited, and the template's new sections were offered to it before",
  });
  // A hero with the template's words already, its counts from an earlier
  // release, isn't offered a draft for new counts alone.
  const sameWords = planSitePatch({
    template: [next],
    stored: [edited(home, "Our home")],
    known: {},
    installed: true,
    sections: { HomeHero: [sectionFingerprint(heroOf(home.content) as Node)] },
  })[0];
  assert.deepEqual(sameWords, {
    kind: "leave",
    slug: "home",
    reason: "it's been edited, and the template has no new sections for it",
  });
});

test("a showcase held back when it came is added once it can be, though the site reached its point", () => {
  // Get started and the overlays came in at point 47. This site ran the
  // patch at 47, when Get started's and the sandbox overlay's forms
  // couldn't be added, so it held both back (its audit details say so);
  // now the template is at 48, and they can be.
  const getStarted = row("get-started");
  const sandbox = row("overlays/try-a-form");
  const whatsNew = row("overlays/whats-new");
  assert.ok(sandbox.id && whatsNew.id);
  const template = [getStarted, sandbox, whatsNew];
  const gone = {
    earlier: template.map((page) => page.slug),
    since: Object.fromEntries(template.map((page) => [page.slug, 47])),
    reached: 47,
    heldBefore: [getStarted.slug, sandbox.slug],
  };
  const actions = planSitePatch({
    template,
    stored: [],
    known: {},
    installed: true,
    gone,
  });
  assert.deepEqual(actions, [
    { kind: "add", slug: getStarted.slug },
    { kind: "add", slug: sandbox.slug },
    // Not held: the site had it, so it was deleted.
    {
      kind: "leave",
      slug: whatsNew.slug,
      reason:
        "it's missing, and this site's template had it, so it was deleted",
    },
  ]);
  // One the audit log shows a person deleted since stays deleted: by its
  // address, or, with a fixed id, by that.
  assert.deepEqual(
    planSitePatch({
      template,
      stored: [],
      known: {},
      installed: true,
      gone: { ...gone, deleted: [getStarted.slug], removed: [sandbox.slug] },
    }).map((action) => action.kind),
    ["leave", "leave", "leave"],
  );
  // With nothing to tell which template the site has, held ones still come.
  assert.deepEqual(
    planSitePatch({
      template,
      stored: [],
      known: {},
      installed: true,
      gone: { ...gone, reached: null },
    }).map((action) => action.kind),
    ["add", "add", "leave"],
  );
  // Still held now: it waits.
  assert.match(
    (
      planSitePatch({
        template: [getStarted],
        stored: [],
        known: {},
        installed: true,
        gone: {
          ...gone,
          held: { [getStarted.slug]: "its form can't be added" },
        },
      })[0] as { reason?: string }
    ).reason ?? "",
    /can't be added: its form can't be added/,
  );
});
