// The site template's sample components (PRD 78, parts A2 and B3): valid
// and published whole, and the about page's cards and every page's stock
// Let's talk section and plain hero are their instances, drawing what the
// plain sections do.
import assert from "node:assert/strict";
import test from "node:test";
import {
  activeProps,
  buildContent,
  type ComponentData,
  componentDataSchema,
  componentDrops,
  componentInstanceBlock,
  countInstances,
  expandInstances,
  instanceIssue,
  isSampleData,
  type PageContent,
  pageContentInputSchema,
  publishedCopy,
  sampleComponentIds,
  siteTemplate,
  templateComponents,
  templateContent,
  unsafeComponentLink,
  withSampleComponents,
  withSampleSections,
} from "@repo/contracts";
import { describeSampleComponents } from "../../src/modules/components/samples.js";

const about = siteTemplate.find((page) => page.slug === "about");
if (!about) throw new Error("The template has no about page");
const byId = new Map(
  templateComponents.map((component) => [component.id, component.data]),
);
const feature = templateComponents.find(
  (component) => component.name === "Feature card",
);
const stat = templateComponents.find(
  (component) => component.name === "Stat card",
);
const letsTalk = templateComponents.find(
  (component) => component.id === sampleComponentIds.letsTalk,
);
const hero = templateComponents.find(
  (component) => component.id === sampleComponentIds.pageHero,
);
/** A template page as the site patch writes it. */
const written = (page: (typeof siteTemplate)[number]) =>
  templateContent(page, { sampleSections: true });
const instancesIn = (content: PageContent) =>
  Object.values(content).filter(
    (node) => node.type.resolvedName === componentInstanceBlock,
  );

/**
 * A tree from ROOT down as nested layers, without their ids, and without
 * hidden layers: they draw nothing (the page hero's mark, hidden in its
 * sample's main, is no layer at all on a plain hero).
 */
function shape(content: PageContent, id = "ROOT"): unknown {
  const node = content[id];
  if (!node) return null;
  return {
    block: node.type.resolvedName,
    props: node.props,
    hidden: node.hidden ?? false,
    name: node.custom?.displayName ?? null,
    children: node.nodes
      .filter((child) => !content[child]?.hidden)
      .map((child) => shape(content, child)),
  };
}

test("the sample components are valid, published whole, under sample ids", () => {
  assert.ok(feature && stat);
  assert.equal(
    new Set(templateComponents.map((component) => component.name)).size,
    templateComponents.length,
  );
  for (const { id, name, data } of templateComponents) {
    assert.ok(isSampleData(id), id);
    const check = componentDataSchema.safeParse(data);
    assert.ok(
      check.success,
      `${name}: ${check.error?.issues.map((issue) => issue.message).join("; ")}`,
    );
    assert.equal(unsafeComponentLink(data), null, name);
    // Nothing waits as a draft: the published copy is the whole component.
    assert.deepEqual(publishedCopy(data), data, name);
    assert.ok(data.variants.length >= 1, `${name} has variants`);
    assert.ok(data.props.length >= 2, `${name} has props`);
    // Every prop and override reaches a layer of the main.
    assert.equal(activeProps(data).length, data.props.length, name);
    for (const variant of data.variants)
      for (const override of variant.overrides)
        assert.ok(data.tree[override.layer], `${name} ${variant.name}`);
  }
  assert.deepEqual(
    feature.data.props.map((prop) => prop.key),
    ["icon", "iconColour", "title", "text", "link"],
  );
  assert.deepEqual(
    feature.data.variants.map((variant) => variant.name),
    ["Highlighted"],
  );
  assert.deepEqual(
    stat.data.variants.map((variant) => variant.name),
    ["Mint", "Rose", "Lemon", "Dark"],
  );
  assert.ok(letsTalk && hero);
  assert.deepEqual(
    letsTalk.data.props.map((prop) => prop.key),
    ["title", "button", "buttonLink", "joined"],
  );
  assert.deepEqual(
    letsTalk.data.variants.map((variant) => variant.name),
    ["Sky"],
  );
  assert.deepEqual(
    hero.data.props.map((prop) => prop.key),
    ["title", "text"],
  );
  // The mark is hidden in the main: "Mark" shows it, "No mark" is kept for
  // pages that chose it before.
  assert.deepEqual(
    hero.data.variants.map((variant) => variant.name),
    ["No mark", "Mark"],
  );
  // The sections are drawn the page's width; the cards their own.
  for (const section of [letsTalk, hero])
    assert.deepEqual(section.data.tree.ROOT?.custom, {}, section.name);
});

test("the about page's cards are instances of the sample components", () => {
  const content = written(about);
  assert.ok(pageContentInputSchema.safeParse(content).success);
  assert.ok(feature && stat);
  assert.equal(countInstances(content, feature.id), 8);
  assert.equal(countInstances(content, stat.id), 4);
  for (const node of Object.values(content)) {
    if (node.type.resolvedName !== componentInstanceBlock) continue;
    const data = byId.get(String(node.props.component));
    assert.ok(data);
    assert.equal(
      instanceIssue(data, {
        variant: (node.props.variant as string | null) ?? null,
        values: node.props.values as Record<string, unknown>,
      }),
      null,
    );
  }
  // The stats take the Default fill and the three variants in turn.
  const variants = Object.values(content)
    .filter((node) => node.props.component === stat.id)
    .map((node) => node.props.variant);
  assert.deepEqual(variants, [null, "mint", "rose", "lemon"]);
  // No other template page holds the cards.
  for (const page of siteTemplate)
    if (page.slug !== "about")
      assert.deepEqual(
        [feature.id, stat.id].map((id) => countInstances(written(page), id)),
        [0, 0],
        page.slug,
      );
});

test("every template page's stock Let's talk and plain hero are instances", () => {
  assert.ok(letsTalk && hero);
  let talks = 0;
  let heroes = 0;
  for (const page of siteTemplate) {
    const content = written(page);
    assert.ok(pageContentInputSchema.safeParse(content).success, page.slug);
    talks += countInstances(content, letsTalk.id);
    heroes += countInstances(content, hero.id);
    for (const node of instancesIn(content)) {
      const data = byId.get(String(node.props.component));
      assert.ok(data, page.slug);
      assert.equal(
        instanceIssue(data, {
          variant: (node.props.variant as string | null) ?? null,
          values: node.props.values as Record<string, unknown>,
        }),
        null,
        page.slug,
      );
    }
    // None is left plain: a Let's talk with other words, or a hero with
    // more than a title and an intro, is the only kind that stays.
    for (const node of Object.values(content)) {
      if (node.type.resolvedName === "LetsTalk" && node.parent === "ROOT")
        assert.notDeepEqual(
          node.props,
          letsTalk.data.tree["letstalk-1"]?.props,
          page.slug,
        );
    }
  }
  // The feature pages, the comparisons and the changelog close on a
  // photograph band since PRD 133, not Let's talk.
  assert.ok(talks > 20, `${talks} Let's talk sections`);
  assert.ok(heroes > 5, `${heroes} page heroes`);
  // Without sampleSections (a preview or test with no components to read)
  // they stay plain sections.
  for (const page of siteTemplate)
    assert.deepEqual(
      [letsTalk.id, hero.id].map((id) =>
        countInstances(templateContent(page), id),
      ),
      [0, 0],
      page.slug,
    );
});

test("expanded, every template page draws what its plain sections do", () => {
  for (const page of siteTemplate) {
    if (page.content) continue;
    const plain = buildContent(page.sections, { nav: page.nav });
    assert.deepEqual(
      shape(expandInstances(written(page), byId, { drafts: false })),
      shape(expandInstances(plain, byId, { drafts: false })),
      page.slug,
    );
  }
});

test("withSampleSections leaves what the samples' props can't set as it is", () => {
  assert.ok(letsTalk && hero);
  const main = letsTalk.data.tree["letstalk-1"]?.props;
  const sections = [
    { block: "LetsTalk", props: structuredClone(main) },
    { block: "LetsTalk", props: { ...main, joined: true } },
    { block: "LetsTalk", props: { ...main, title: "Other words" } },
    { block: "LetsTalk", name: "Closing", props: structuredClone(main) },
    { block: "PageHero", props: { title: "A title", text: "An intro" } },
    { block: "PageHero", props: { title: "A title", text: "" } },
    { block: "PageHero", props: { title: "A title" } },
    {
      block: "PageHero",
      props: { title: "A title", text: "An intro", crumbs: [] },
    },
    { block: "Faq", props: {} },
  ] as const;
  const swapped = withSampleSections(
    sections as unknown as Parameters<typeof withSampleSections>[0],
  );
  assert.deepEqual(
    swapped.map((spec) =>
      spec.block === componentInstanceBlock ? spec.props : spec.block,
    ),
    [
      { component: letsTalk.id, variant: null, values: {}, overrides: [] },
      "LetsTalk",
      "LetsTalk",
      "LetsTalk",
      {
        component: hero.id,
        variant: null,
        values: { title: "A title", text: "An intro" },
        overrides: [],
      },
      "PageHero",
      "PageHero",
      "PageHero",
      "Faq",
    ],
  );
});

test("expanded, the about page draws what the plain preset does", () => {
  const plain = buildContent(
    about.sections.map(({ instances: _, ...section }) => section),
    { nav: about.nav },
  );
  assert.equal(instancesIn(plain).length, 0);
  // A copy without shared objects: the instances share the main's.
  const expanded = JSON.parse(
    JSON.stringify(expandInstances(written(about), byId, { drafts: false })),
  ) as PageContent;
  // The Feature card's main fills with the dark grid's own colour, for its
  // canvas and thumbnail; on the about page's dark grid it doesn't show.
  const fill = "var(--neutral)";
  let filled = 0;
  for (const node of Object.values(expanded)) {
    const desktop = (
      node.props.style as { desktop?: Record<string, unknown> } | undefined
    )?.desktop;
    if (node.custom?.displayName === "Item" && desktop?.background === fill) {
      delete desktop.background;
      filled++;
    }
  }
  assert.equal(filled, 8);
  assert.deepEqual(shape(expanded), shape(plain));
  // And the grid they sit on is that colour.
  const grid = Object.values(plain).find((node) =>
    node.nodes.some((child) => plain[child]?.custom?.displayName === "Item"),
  );
  const section = grid?.parent ? plain[grid.parent] : undefined;
  const background = (
    [grid, section].map(
      (node) =>
        (node?.props.style as { desktop?: Record<string, unknown> } | undefined)
          ?.desktop?.background,
    ) as unknown[]
  ).find(Boolean);
  assert.equal(background, fill);
});

test("a page holds instances only of the sample components the site has", () => {
  assert.ok(feature && stat);
  const content = written(about);
  // All there: unchanged.
  assert.equal(withSampleComponents(content, new Set(byId.keys())), content);
  // None: all plain, as the template draws them.
  const none = withSampleComponents(content, new Set());
  assert.deepEqual(none, expandInstances(content, byId, { drafts: false }));
  // One deleted: its instances become layers, the others' stay.
  const some = withSampleComponents(
    content,
    new Set([...byId.keys()].filter((id) => id !== feature.id)),
  );
  assert.equal(countInstances(some, feature.id), 0);
  assert.equal(countInstances(some, stat.id), 4);
  assert.ok(pageContentInputSchema.safeParse(some).success);
});

test("the site patch's line about the sample components", () => {
  assert.equal(
    describeSampleComponents(
      { added: ["Feature card", "Stat card"], updated: [], kept: [] },
      false,
    ),
    "Components: Adds the sample Feature card and Stat card, published, which the template's pages use. Insert → Components in the page editor shows them.",
  );
  assert.equal(
    describeSampleComponents(
      {
        added: [],
        updated: ["Stat card"],
        kept: [{ name: "Feature card", reason: "deleted" }],
      },
      true,
    ),
    "Components: Brought the sample Stat card up to the template, as it was an older template's copy; left Feature card alone, because an admin deleted it. Insert → Components in the page editor shows them.",
  );
  // Why a page draws a sample's cards as layers is said, each time.
  assert.equal(
    describeSampleComponents(
      {
        added: [],
        updated: [],
        kept: [
          { name: "Feature card", reason: "changed" },
          { name: "Stat card", reason: "draft" },
        ],
      },
      false,
    ),
    "Components: Left Feature card alone, because an admin changed it, so the template's pages draw it as plain layers instead; left Stat card alone, because it has unpublished changes (its live copy is still the template's, so pages keep using it).",
  );
  assert.match(
    describeSampleComponents(
      {
        added: ["Stat card"],
        updated: [],
        kept: [
          { name: "Feature card", reason: "name" },
          { name: "Feature card", reason: "full" },
        ],
      },
      true,
    ),
    /^Components: Added the sample Stat card, .*; left Feature card out, because a component took its name while the patch ran, so the template's pages draw it as plain layers; left Feature card out, because the site has 200 components, the most it can, so the template's pages draw it as plain layers\. Insert/,
  );
  // Those left for the same reason share a clause.
  assert.equal(
    describeSampleComponents(
      {
        added: [],
        updated: [],
        kept: [
          { name: "Feature card", reason: "full" },
          { name: "Stat card", reason: "deleted" },
          { name: "Let's talk", reason: "full" },
          { name: "Page hero", reason: "full" },
        ],
      },
      true,
    ),
    "Components: Left Feature card, Let's talk and Page hero out, because the site has 200 components, the most it can, so the template's pages draw them as plain layers; left Stat card alone, because an admin deleted it.",
  );
  assert.equal(
    describeSampleComponents({ added: [], updated: [], kept: [] }, true),
    "Components: the sample components are up to date.",
  );
  // One kept for the site's own pages names them and what would break; an
  // update that keeps everything names where it shows now too.
  assert.equal(
    describeSampleComponents(
      {
        added: [],
        updated: ["Stat card"],
        elsewhere: [{ name: "Stat card", places: ["/services"] }],
        kept: [
          {
            name: "Feature card",
            reason: "used",
            places: ["/services", "/about (fr)", "the split test Hero"],
            drops: ["variant legacy"],
          },
        ],
      },
      true,
    ),
    "Components: Brought the sample Stat card up to the template, as it was an older template's copy; Stat card now shows the template's copy on /services too (it keeps every prop, variant and layer they may set); left Feature card alone, because it's used on your pages (/services, /about (fr) and the split test Hero), and the template's copy drops its variant legacy, which their instances may set, so the template's pages draw it as plain layers instead. Insert → Components in the page editor shows them.",
  );
  assert.match(
    describeSampleComponents(
      {
        added: [],
        updated: ["Stat card"],
        elsewhere: [{ name: "Stat card", places: ["/services"] }],
        kept: [],
      },
      false,
    ),
    /; Stat card will show the template's copy on \/services too /,
  );
});

test("componentDrops names what a newer copy drops of what an older one's instances can set", () => {
  assert.ok(feature && stat);
  const data = feature.data;
  assert.deepEqual(componentDrops(data, data), []);
  // Adding is fine: a prop, a choice, a variant, a layer.
  const more = structuredClone(data) as ComponentData;
  more.props.push({
    ...(more.props[2] as ComponentData["props"][number]),
    key: "subtitle",
  });
  const icon = more.props.find((prop) => prop.key === "icon");
  icon?.options?.push("new-icon");
  more.variants.push({
    ...(more.variants[0] as ComponentData["variants"][number]),
    id: "quiet",
  });
  assert.deepEqual(componentDrops(data, more), []);
  // Each thing an instance of the older one may set, dropped or changed.
  const less = structuredClone(data) as ComponentData;
  less.props = less.props
    .filter((prop) => prop.key !== "text")
    .map((prop) =>
      prop.key === "title"
        ? { ...prop, kind: "option", options: ["A"] }
        : prop.key === "icon"
          ? {
              ...prop,
              options: prop.options?.filter((option) => option !== "zap"),
            }
          : prop,
    ) as ComponentData["props"];
  less.variants = [];
  const layer = Object.keys(less.tree).find((id) => id !== "ROOT") as string;
  delete less.tree[layer];
  assert.deepEqual(componentDrops(data, less), [
    "prop icon's choice zap",
    "prop title's kind (text, now option)",
    "prop text",
    ...data.variants.map((variant) => `variant ${variant.id}`),
    `layer ${layer}`,
  ]);
  // The about page's stats, released without Dark, are fine with it now.
  const withoutDark = {
    ...stat.data,
    variants: stat.data.variants.filter((variant) => variant.id !== "dark"),
  };
  assert.deepEqual(componentDrops(withoutDark, stat.data), []);
  assert.deepEqual(componentDrops(stat.data, withoutDark), ["variant dark"]);
});
