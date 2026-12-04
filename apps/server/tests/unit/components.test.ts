import assert from "node:assert/strict";
import test from "node:test";
import {
  activeProps,
  applyOverrides,
  applyVariant,
  buildContent,
  type ComponentData,
  compileStyles,
  componentDataSchema,
  componentLimits,
  componentStates,
  componentTreeFrom,
  componentTreeIssue,
  componentUpdateSchema,
  diffOverrides,
  expandInstances,
  importPageInputSchema,
  initialStates,
  instanceIssue,
  instanceLayers,
  instancesIn,
  layerSettings,
  nestingIssue,
  nestingOf,
  type PageContent,
  pageContentSchema,
  pageTextFields,
  patchVariants,
  publishedCopy,
  readPath,
  readyVariants,
  resolveInstance,
  type Styles,
  setInstanceText,
  stateGroupOf,
  structureChanged,
  swapInstance,
  tidyComponent,
  valueFits,
  withNested,
} from "@repo/contracts";

// Reusable components (PRD 78): what an instance shows, built from the main,
// its variant, its values and its overrides, and how pages expand them.

const node = (
  resolvedName: string,
  props: Record<string, unknown>,
  parent: string | null,
  nodes: string[] = [],
): PageContent[string] =>
  ({
    type: { resolvedName },
    isCanvas: nodes.length > 0 || resolvedName === "Page",
    props,
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  }) as PageContent[string];

const card = (): ComponentData => ({
  tree: {
    ROOT: node("Page", {}, null, ["card"]),
    card: node("Stack", {}, "ROOT", ["title", "cta"]),
    title: node("Text", { text: "Starter", tag: "h3" }, "card"),
    cta: node(
      "Button",
      { label: "Buy", href: "/buy", variant: "dark" },
      "card",
    ),
  },
  props: [
    {
      key: "title",
      label: "Title",
      kind: "text",
      layer: "title",
      prop: "text",
    },
  ],
  variants: [
    {
      id: "secondary",
      name: "Secondary",
      draft: false,
      overrides: [
        { layer: "cta", prop: "variant", value: "light" },
        { layer: "title", prop: "text", value: "From Secondary" },
      ],
    },
    {
      id: "compact",
      name: "Compact",
      draft: true,
      overrides: [{ layer: "cta", prop: "hidden", value: true }],
    },
  ],
});

test("an instance shows the main, then its variant, then its values, then its overrides", () => {
  const { tree, variant } = resolveInstance(
    card(),
    {
      variant: "secondary",
      values: { title: "Pro" },
      overrides: [{ layer: "cta", prop: "label", value: "Upgrade" }],
    },
    { drafts: false },
  );
  assert.equal(variant?.id, "secondary");
  assert.equal(
    tree.title?.props.text,
    "Pro",
    "the value wins over the variant",
  );
  assert.equal(tree.cta?.props.variant, "light", "the variant's style shows");
  assert.equal(tree.cta?.props.label, "Upgrade");
  assert.equal(
    card().tree.title?.props.text,
    "Starter",
    "the main is untouched",
  );
});

test("Default shows the main as it is", () => {
  const { tree } = resolveInstance(
    card(),
    { variant: null, values: {}, overrides: [] },
    { drafts: false },
  );
  assert.deepEqual(tree, card().tree);
});

test("a draft variant never shows on a live page, only in the editor", () => {
  const instance = { variant: "compact", values: {}, overrides: [] };
  const live = resolveInstance(card(), instance, { drafts: false });
  assert.equal(live.variant, null);
  assert.equal(live.tree.cta?.hidden, false);
  const editor = resolveInstance(card(), instance, { drafts: true });
  assert.equal(editor.variant?.id, "compact");
  assert.equal(editor.tree.cta?.hidden, true);
});

test("an override whose layer was removed from the main is dropped and reported", () => {
  const data = card();
  delete data.tree.cta;
  data.tree.card = { ...data.tree.card, nodes: ["title"] } as never;
  const { tree, dropped } = resolveInstance(
    data,
    {
      variant: null,
      values: {},
      overrides: [
        { layer: "cta", prop: "label", value: "Gone" },
        { layer: "title", prop: "style.desktop.color", value: "#ff0000" },
      ],
    },
    { drafts: false },
  );
  assert.deepEqual(dropped, [{ layer: "cta", prop: "label", value: "Gone" }]);
  assert.equal(
    readPath(tree.title?.props, "style.desktop.color"),
    "#ff0000",
    "an override of a style survives edits to the main",
  );
});

test("an override that would break a page's checks is refused, its layer kept", () => {
  const { tree, refused } = applyOverrides(card().tree, [
    { layer: "cta", prop: "href", value: "javascript:alert(1)" },
    { layer: "cta", prop: "label", value: "Fine" },
    { layer: "title", prop: "text", value: ["not", "words"] },
  ]);
  assert.equal(tree.cta?.props.href, "/buy");
  assert.equal(
    tree.cta?.props.label,
    "Buy",
    "the layer's overrides go together",
  );
  assert.equal(tree.title?.props.text, "Starter");
  assert.equal(refused.length, 3);
});

test("null unsets a setting, and a path never reaches a prototype", () => {
  const { tree, dropped } = applyOverrides(card().tree, [
    { layer: "cta", prop: "href", value: null },
    { layer: "cta", prop: "__proto__.polluted", value: true },
  ]);
  assert.equal(Object.hasOwn(tree.cta?.props ?? {}, "href"), false);
  assert.equal(dropped.length, 1);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("a page's instances expand into plain layers, the main taking the instance's place", () => {
  const page: PageContent = {
    ROOT: node("Page", {}, null, ["hero", "inst"]),
    hero: node("Section", {}, "ROOT"),
    inst: node(
      "ComponentInstance",
      {
        component: "c1",
        variant: "secondary",
        values: { title: "Team" },
        overrides: [],
      },
      "ROOT",
    ),
    gone: node(
      "ComponentInstance",
      { component: "missing", variant: null, values: {}, overrides: [] },
      "hero",
    ),
  };
  page.hero = { ...page.hero, nodes: ["gone"] } as never;
  const out = expandInstances(page, new Map([["c1", card()]]), {
    drafts: false,
  });
  assert.equal(out.inst?.type.resolvedName, "Stack");
  assert.equal(out.inst?.parent, "ROOT");
  assert.deepEqual(out.inst?.nodes, ["inst--title", "inst--cta"]);
  assert.equal(out["inst--title"]?.props.text, "Team");
  assert.equal(out["inst--title"]?.parent, "inst");
  assert.equal(out.gone, undefined, "an instance of a deleted component goes");
  assert.deepEqual(out.hero?.nodes, []);
  assert.equal(pageContentSchema.safeParse(out).success, true);
});

test("detaching gives the same layers with fresh ids", () => {
  let n = 0;
  const layers = instanceLayers(
    card(),
    "inst",
    {
      parent: "ROOT",
      hidden: false,
      props: { component: "c1", variant: null, values: {}, overrides: [] },
    },
    { drafts: true, idFor: () => `fresh${++n}` },
  );
  assert.ok(layers);
  assert.equal(layers.root, "inst");
  assert.deepEqual(Object.keys(layers.nodes).sort(), [
    "fresh1",
    "fresh2",
    "inst",
  ]);
});

test("a page holds an instance as a leaf with valid props", () => {
  const page = (props: Record<string, unknown>, nodes: string[] = []) => ({
    ROOT: node("Page", {}, null, ["inst"]),
    inst: { ...node("ComponentInstance", props, "ROOT"), nodes },
  });
  const ok = { component: "c1", variant: null, values: {}, overrides: [] };
  assert.equal(pageContentSchema.safeParse(page(ok)).success, true);
  // Craft.js drops null props when it saves, so Default has no variant.
  const saved = { component: "c1", values: {}, overrides: [] };
  assert.equal(pageContentSchema.safeParse(page(saved)).success, true);
  assert.equal(instanceIssue(card(), saved), null);
  const drawn = expandInstances(page(saved), new Map([["c1", card()]]), {
    drafts: false,
  });
  assert.equal(drawn.inst?.type.resolvedName, "Stack");
  assert.equal(
    pageContentSchema.safeParse(page({ ...ok, extra: 1 })).success,
    false,
  );
  assert.equal(
    pageContentSchema.safeParse(
      page({ ...ok, overrides: [{ layer: "a", prop: "a..b", value: 1 }] }),
    ).success,
    false,
  );
});

test("a component's tree is one layer, with no header, test or lock; its main isn't an instance", () => {
  assert.equal(componentTreeIssue(card().tree), null);
  const two = card().tree;
  two.ROOT = { ...two.ROOT, nodes: ["card", "extra"] } as never;
  assert.match(componentTreeIssue(two) ?? "", /one layer/);
  // Part B2: a layer inside may be another component's instance.
  const nested = card().tree;
  nested.title = node(
    "ComponentInstance",
    { component: "c2", variant: null, values: {}, overrides: [] },
    "card",
  );
  assert.equal(componentTreeIssue(nested), null);
  // PRD 95, part C: only an overlay's own Discount code gets its code.
  const coded = card().tree;
  coded.title = node("DiscountCode", { code: "WELCOME15" }, "card");
  assert.equal(
    componentTreeIssue(coded),
    "A component can't hold a discount code",
  );
  const main = card().tree;
  main.card = node(
    "ComponentInstance",
    { component: "c2", variant: null, values: {}, overrides: [] },
    "ROOT",
  );
  delete main.title;
  delete main.cta;
  assert.match(
    componentTreeIssue(main) ?? "",
    /main can't be another component/,
  );
  assert.equal(componentDataSchema.safeParse(card()).success, true);
  const clash = card();
  clash.variants.push({ ...clash.variants[0], id: "x" } as never);
  assert.equal(componentDataSchema.safeParse(clash).success, false);
});

test("a layer of a page becomes a component's tree with its ids kept", () => {
  const page: PageContent = {
    ROOT: node("Page", {}, null, ["hero"]),
    hero: node("Section", {}, "ROOT", ["title"]),
    title: node("Text", { text: "Hi" }, "hero"),
  };
  const tree = componentTreeFrom(page, "hero");
  assert.ok(tree);
  assert.deepEqual(tree.ROOT?.nodes, ["hero"]);
  assert.equal(tree.hero?.parent, "ROOT");
  assert.equal(tree.title?.props.text, "Hi");
  assert.equal(componentTreeFrom(page, "ROOT"), null);
});

test("a variant edited on the canvas saves as overrides; structure changes are spotted", () => {
  const main = card().tree;
  const edited = structuredClone(main);
  (edited.cta as { props: Record<string, unknown> }).props.variant = "accent";
  (edited.title as { props: Record<string, unknown> }).props.style = {
    desktop: { color: "#111111" },
  };
  (edited.cta as { hidden: boolean }).hidden = true;
  assert.deepEqual(diffOverrides(main, edited), [
    { layer: "title", prop: "style.desktop.color", value: "#111111" },
    { layer: "cta", prop: "variant", value: "accent" },
    { layer: "cta", prop: "hidden", value: true },
  ]);
  assert.equal(structureChanged(main, edited), false);
  const moved = structuredClone(main);
  (moved.card as { nodes: string[] }).nodes = ["cta", "title"];
  assert.equal(structureChanged(main, moved), true);
});

test("tidying drops props and overrides whose layer is gone", () => {
  const data = card();
  delete data.tree.title;
  data.tree.card = { ...data.tree.card, nodes: ["cta"] } as never;
  const { data: tidy, dropped } = tidyComponent(data);
  assert.equal(dropped, 2);
  assert.deepEqual(tidy.props, []);
  assert.equal(tidy.variants[0]?.overrides.length, 1);
});

test("the published copy leaves draft variants out unless they're published with it", () => {
  assert.deepEqual(
    publishedCopy(card()).variants.map((variant) => variant.id),
    ["secondary"],
  );
  const both = publishedCopy(readyVariants(card(), ["compact"])).variants;
  assert.deepEqual(
    both.map((variant) => [variant.id, variant.draft]),
    [
      ["secondary", false],
      ["compact", false],
    ],
  );
});

test("a layer offers its words, links, images, colours and visibility as props", () => {
  const button = layerSettings(card().tree.cta as never).map((s) => s.prop);
  assert.deepEqual(button, ["label", "href", "variant", "hidden"]);
  const section = layerSettings(
    node(
      "PricingPlans",
      {
        heading: "Plans",
        plans: [{ name: "Pro", cta: { label: "Go", href: "/go" } }],
        style: { desktop: { color: "#000" } },
      },
      "ROOT",
    ) as never,
  ).map((s) => `${s.kind}:${s.prop}`);
  assert.deepEqual(section, [
    "text:heading",
    "text:plans.0.name",
    "text:plans.0.cta.label",
    "link:plans.0.cta.href",
    "toggle:hidden",
  ]);
});

test("an agent's instance names a real variant and sets its props' values by kind", () => {
  const data = card();
  data.props.push(
    {
      key: "dark",
      label: "Dark",
      kind: "toggle",
      layer: "card",
      prop: "dark",
    },
    {
      key: "size",
      label: "Size",
      kind: "option",
      layer: "cta",
      prop: "size",
      options: ["sm", "lg"],
    },
  );
  const issue = (variant: string | null, values: Record<string, unknown>) =>
    instanceIssue(data, { variant, values });
  assert.equal(issue(null, {}), null);
  assert.equal(
    issue("compact", { title: "Pro", dark: true, size: "lg" }),
    null,
  );
  assert.match(issue("tertiary", {}) ?? "", /no variant "tertiary"/);
  assert.match(issue(null, { price: "£9" }) ?? "", /no prop "price"/);
  assert.match(issue(null, { title: 9 }) ?? "", /"title" is text/);
  assert.match(issue(null, { dark: "yes" }) ?? "", /"dark" is true or false/);
  assert.match(issue(null, { size: "xl" }) ?? "", /"size" is one of sm, lg/);
});

test("an imported page can place an instance, which builds as a leaf", () => {
  const input = importPageInputSchema.parse({
    sourceUrl: "https://old-site.example/plans",
    title: "Plans",
    slug: "plans",
    sections: [
      {
        block: "ComponentInstance",
        props: { component: "cmp_card", values: { title: "Pro" } },
      },
    ],
  });
  const content = pageContentSchema.parse(buildContent(input.sections));
  const [id] = content.ROOT?.nodes ?? [];
  assert.equal(content[id ?? ""]?.type.resolvedName, "ComponentInstance");
  assert.deepEqual(content[id ?? ""]?.props, {
    component: "cmp_card",
    variant: null,
    values: { title: "Pro" },
    overrides: [],
  });
  assert.equal(
    importPageInputSchema.safeParse({
      ...input,
      sections: [
        { block: "ComponentInstance", props: { component: "x", extra: 1 } },
      ],
    }).success,
    false,
  );
});

test("where the main has nothing or null, an override sets any value, and the layer is still checked", () => {
  const main = card().tree;
  main.title = {
    ...main.title,
    props: { ...main.title?.props, style: null },
  } as never;
  const { tree, refused } = applyOverrides(main, [
    { layer: "title", prop: "eyebrow", value: ["a", "list"] },
    { layer: "cta", prop: "extra", value: { nested: true } },
    { layer: "title", prop: "style", value: { desktop: { color: "#ff0000" } } },
    { layer: "cta", prop: "label", value: null },
    // A tag a Button can't have fails the page's checks: the layer keeps its
    // settings and this override comes back refused.
    { layer: "cta", prop: "tag", value: "marquee" },
  ]);
  assert.deepEqual(
    refused.map((each) => each.prop),
    ["extra", "label", "tag"],
  );
  assert.deepEqual(tree.title?.props.eyebrow, ["a", "list"]);
  assert.equal(readPath(tree.title?.props, "style.desktop.color"), "#ff0000");
  assert.equal(
    tree.cta?.props.label,
    "Buy",
    "refused with the rest of its layer",
  );
});

test("a style set on the canvas where the main's is null saves key by key and shows", () => {
  const main = card().tree;
  main.title = {
    ...main.title,
    props: { ...main.title?.props, style: null },
  } as never;
  const edited = structuredClone(main);
  (edited.title as { props: Record<string, unknown> }).props.style = {
    desktop: { color: "#111111" },
  };
  const overrides = diffOverrides(main, edited);
  assert.deepEqual(overrides, [
    { layer: "title", prop: "style.desktop.color", value: "#111111" },
  ]);
  const { tree, refused } = applyOverrides(main, overrides);
  assert.deepEqual(refused, []);
  assert.equal(readPath(tree.title?.props, "style.desktop.color"), "#111111");
});

test("an instance in a linked slot goes from the slot too when its component is gone", () => {
  const page: PageContent = {
    ROOT: node("Page", {}, null, ["hero"]),
    hero: node("Section", {}, "ROOT"),
    gone: node(
      "ComponentInstance",
      { component: "missing", variant: null, values: {}, overrides: [] },
      "hero",
    ),
  };
  page.hero = { ...page.hero, linkedNodes: { aside: "gone" } } as never;
  const out = expandInstances(page, new Map(), { drafts: false });
  assert.equal(out.gone, undefined);
  assert.deepEqual(out.hero?.linkedNodes, {});
});

test("a prop's value is its kind: words for text, a switch for a toggle, a choice for an option", () => {
  const prop = (kind: string, options?: string[]) =>
    ({
      key: "p",
      label: "P",
      kind,
      layer: "title",
      prop: "text",
      ...(options ? { options } : {}),
    }) as ComponentData["props"][number];
  assert.ok(valueFits(prop("text"), "Hello"));
  assert.ok(!valueFits(prop("text"), ["Hello"]));
  assert.ok(valueFits(prop("toggle"), false));
  assert.ok(!valueFits(prop("toggle"), "false"));
  assert.ok(valueFits(prop("option", ["s", "m"]), "m"));
  assert.ok(!valueFits(prop("option", ["s", "m"]), "xl"));
});

test("a prop whose layer is gone stays in the draft but isn't offered", () => {
  const data = card();
  delete data.tree.title;
  data.tree.card = { ...data.tree.card, nodes: ["cta"] } as never;
  assert.deepEqual(activeProps(data), []);
  assert.equal(data.props.length, 1, "kept for an undo");
  assert.deepEqual(
    activeProps(card()).map((prop) => prop.key),
    ["title"],
  );
});

test("an instance's words are fields of the page, and a translation writes them back to the instance", () => {
  const page: PageContent = {
    ROOT: node("Page", {}, null, ["intro", "inst"]),
    intro: node("Text", { text: "Welcome", tag: "p" }, "ROOT"),
    inst: node(
      "ComponentInstance",
      {
        component: "c1",
        variant: null,
        values: { title: "Team" },
        overrides: [],
      },
      "ROOT",
    ),
  };
  const parts = new Map([["c1", { ...card(), name: "Plan card" }]]);
  const fields = pageTextFields(page, parts);
  assert.deepEqual(
    fields.map((field) => [field.key, field.text]),
    [
      ["intro:text", "Welcome"],
      ["inst:values.title", "Team"],
      ["inst--cta:label", "Buy"],
    ],
  );
  assert.equal(fields[1]?.label, "Plan card Title");
  const copy = structuredClone(page);
  assert.ok(setInstanceText(copy, "inst:values.title", "Équipe"));
  assert.ok(setInstanceText(copy, "inst--cta:label", "Acheter"));
  assert.ok(
    !setInstanceText(copy, "intro:text", "Bienvenue"),
    "not an instance's",
  );
  assert.deepEqual(copy.inst?.props, {
    component: "c1",
    variant: null,
    values: { title: "Équipe" },
    overrides: [{ layer: "cta", prop: "label", value: "Acheter" }],
  });
  const shown = expandInstances(copy, parts, { drafts: false });
  assert.equal(shown["inst--title"]?.props.text, "Équipe");
  assert.equal(shown["inst--cta"]?.props.label, "Acheter");
});

test("a variant's change touches that variant only, and a deleted one isn't brought back half-made", () => {
  const loud = {
    id: "loud",
    name: "Loud",
    draft: false,
    overrides: [{ layer: "cta", prop: "label", value: "Now!" }],
  };
  const quiet = { id: "quiet", name: "Quiet", draft: true, overrides: [] };
  const both = [loud, quiet];
  // An edit on Quiet's canvas leaves Loud as a publish just made it.
  const edited = patchVariants(both, {
    id: "quiet",
    overrides: [{ layer: "cta", prop: "label", value: "Later" }],
  });
  assert.deepEqual(edited?.[0], loud);
  assert.deepEqual(edited?.[1], {
    ...quiet,
    overrides: [{ layer: "cta", prop: "label", value: "Later" }],
  });
  assert.deepEqual(
    patchVariants(both, { id: "quiet", draft: false })?.map((v) => v.draft),
    [false, false],
  );
  assert.deepEqual(
    patchVariants(both, { id: "loud", name: "Shout" })?.map((v) => v.name),
    ["Shout", "Quiet"],
  );
  // Moved, clamped to the end; removed; removing one already gone is a
  // no-op.
  assert.deepEqual(
    patchVariants(both, { id: "loud", index: 9 })?.map((v) => v.id),
    ["quiet", "loud"],
  );
  assert.deepEqual(
    patchVariants(both, { id: "quiet", index: 0 })?.map((v) => v.id),
    ["quiet", "loud"],
  );
  assert.deepEqual(patchVariants(both, { id: "loud", remove: true }), [quiet]);
  assert.deepEqual(patchVariants(both, { id: "gone", remove: true }), both);
  // A new one needs all of it; part of one that was deleted elsewhere is
  // refused, rather than coming back as a variant with no name.
  assert.deepEqual(
    patchVariants(both, {
      id: "bold",
      name: "Bold",
      overrides: [],
      draft: true,
      index: 1,
    })?.map((v) => v.id),
    ["loud", "bold", "quiet"],
  );
  assert.equal(patchVariants(both, { id: "gone", draft: false }), null);
  // The schema takes a whole list or one variant's change, not both.
  assert.equal(
    componentUpdateSchema.safeParse({ variant: { id: "loud", draft: true } })
      .success,
    true,
  );
  assert.equal(
    componentUpdateSchema.safeParse({
      variants: both,
      variant: { id: "loud", draft: true },
    }).success,
    false,
  );
});

test("Apply makes a variant the main: its settings in the layers, its props' defaults, a draft one gone", () => {
  const base = card();
  const data: ComponentData = {
    ...base,
    props: base.props.map((prop) => ({ ...prop, default: "Starter" })),
  };
  const applied = applyVariant(data, "secondary");
  assert.ok(applied);
  assert.equal(applied.tree.cta?.props.variant, "light");
  assert.equal(applied.tree.title?.props.text, "From Secondary");
  // A prop with a default takes the variant's value, so Default shows it.
  assert.equal(applied.props[0]?.default, "From Secondary");
  // A published variant stays, as live pages may show it.
  assert.deepEqual(
    applied.variants.map((variant) => variant.id),
    ["secondary", "compact"],
  );
  // A draft one goes: it's the main now.
  const compact = applyVariant(card(), "compact");
  assert.equal(compact?.tree.cta?.hidden, true);
  assert.deepEqual(
    compact?.variants.map((variant) => variant.id),
    ["secondary"],
  );
  // A prop with no default is left as it is.
  assert.deepEqual(compact?.props, card().props);
  assert.equal(applyVariant(card(), "gone"), null);
  assert.equal(base.tree.cta?.props.variant, "dark", "the input is untouched");
});

// Part B: states that play as a whole, Swap component and where it's used.

const styleOf = (layer: PageContent[string] | undefined) =>
  layer?.props.style as Styles | undefined;

const styled = (states: "whole" | undefined): ComponentData => {
  const data = card();
  data.tree.ROOT = {
    ...(data.tree.ROOT as PageContent[string]),
    custom: states ? { states } : {},
  };
  data.tree.card = {
    ...(data.tree.card as PageContent[string]),
    props: { style: { hover: { background: "var(--sky)" } } },
  };
  data.tree.cta = {
    ...(data.tree.cta as PageContent[string]),
    props: {
      ...data.tree.cta?.props,
      style: { pressed: { scale: 0.98 }, within: "cstale" },
    },
  };
  return data;
};

test("a group's states play on the layers inside it, by mouse, keyboard or press", () => {
  const inside = compileStyles(
    {
      hover: { opacity: 0.5 },
      pressed: { background: "var(--sky)" },
      within: "cabc",
    },
    ".x",
  );
  assert.match(inside, /\.sg-cabc:hover \.x\{opacity:0\.5/);
  assert.match(inside, /\.sg-cabc:has\(:focus-visible\) \.x\{opacity:0\.5/);
  assert.match(inside, /\.sg-cabc:active \.x\{background:var\(--sky\)/);
  assert.doesNotMatch(inside, /\.x:hover/);
  const group = compileStyles({ hover: { opacity: 0.5 }, group: "cabc" }, ".x");
  assert.match(group, /\.x:hover\{opacity:0\.5/);
  assert.match(group, /\.x:has\(:focus-visible\)\{opacity:0\.5/);
  // A name that isn't a group's plays on the layer itself.
  const odd = compileStyles(
    { hover: { opacity: 0.5 }, within: "x y{}" } as never,
    ".x",
  );
  assert.match(odd, /\.x:hover\{opacity:0\.5/);
  assert.doesNotMatch(odd, /sg-/);
});

test("a page's layer names its state group by a short plain word", () => {
  const page = (style: unknown): PageContent => ({
    ROOT: node("Page", {}, null, ["box"]),
    box: node("Stack", { style }, "ROOT"),
  });
  assert.equal(
    pageContentSchema.safeParse(page({ group: "c1x2", within: "c9" })).success,
    true,
  );
  for (const style of [
    { group: "C1" },
    { within: "a b" },
    { group: 3 },
    { within: "x".repeat(25) },
  ])
    assert.equal(
      pageContentSchema.safeParse(page(style)).success,
      false,
      JSON.stringify(style),
    );
});

test("an instance whose states play as a whole groups its main, and layers with states play with it", () => {
  const group = stateGroupOf("comp_1");
  assert.match(group, /^c[a-z0-9]+$/);
  assert.equal(stateGroupOf("comp_1"), group, "the same every time");
  const whole = instanceLayers(
    styled("whole"),
    "i1",
    {
      parent: "ROOT",
      hidden: false,
      props: { component: "comp_1", values: {}, overrides: [] },
    },
    { drafts: true },
  );
  assert.ok(whole);
  assert.equal(styleOf(whole.nodes.i1)?.group, group);
  assert.equal(styleOf(whole.nodes["i1--cta"])?.within, group);
  assert.equal(
    styleOf(whole.nodes["i1--title"]),
    undefined,
    "a layer without states is left alone",
  );
  // By layer, the stale group a layer kept goes and none is set.
  const layers = instanceLayers(
    styled(undefined),
    "i1",
    {
      parent: "ROOT",
      hidden: false,
      props: { component: "comp_1", values: {}, overrides: [] },
    },
    { drafts: true },
  );
  assert.ok(layers);
  assert.equal(styleOf(layers.nodes.i1)?.group, undefined);
  assert.equal(styleOf(layers.nodes["i1--cta"])?.within, undefined);
  assert.deepEqual(styleOf(layers.nodes["i1--cta"])?.pressed, {
    scale: 0.98,
  });
  assert.equal(componentStates(styled("whole").tree), "whole");
  assert.equal(componentStates(styled(undefined).tree), "layers");
});

test("layers made a component play as a whole, unless a layer inside plays its own", () => {
  const page = (inner: unknown): PageContent => ({
    ROOT: node("Page", {}, null, ["box"]),
    box: node("Stack", { style: { group: "cold" } }, "ROOT", ["label"]),
    label: node("Text", { text: "Hi", style: inner }, "box"),
  });
  const played = componentTreeFrom(
    page({ hover: { opacity: 1 }, within: "cold" }),
    "box",
  );
  assert.ok(played);
  assert.equal(
    played.ROOT?.custom?.states,
    "whole",
    "its old group's layer counts",
  );
  assert.equal(styleOf(played.box)?.group, undefined, "the old group goes");
  assert.equal(styleOf(played.label)?.within, undefined);
  const own = componentTreeFrom(page({ hover: { opacity: 1 } }), "box");
  assert.ok(own);
  assert.equal(own.ROOT?.custom?.states, undefined);
  assert.equal(initialStates(own), "layers");
  // A site block's main has no styles to group by.
  const block: PageContent = {
    ROOT: node("Page", {}, null, ["hero"]),
    hero: node("HeroBlock", {}, "ROOT"),
  };
  const tree = componentTreeFrom(block, "hero");
  assert.ok(tree);
  assert.equal(initialStates(tree), "layers");
  tree.ROOT = {
    ...(tree.ROOT as PageContent[string]),
    custom: { states: "whole" },
  };
  assert.equal(componentStates(tree), "layers");
});

test("a swapped instance keeps the variant of the same name, the values that fit and the overrides of layers it has", () => {
  const from = card();
  from.props.push({
    key: "price",
    label: "Price",
    kind: "text",
    layer: "cta",
    prop: "label",
  });
  const to: ComponentData & { id: string } = {
    ...card(),
    id: "comp_2",
    tree: {
      ROOT: node("Page", {}, null, ["card"]),
      card: node("Stack", {}, "ROOT", ["title"]),
      title: node("Text", { text: "Other" }, "card"),
    },
    props: [
      {
        key: "title",
        label: "Title",
        kind: "text",
        layer: "title",
        prop: "text",
      },
      {
        key: "price",
        label: "Price",
        kind: "toggle",
        layer: "title",
        prop: "hidden",
      },
    ],
    variants: [{ id: "v2", name: " secondary ", draft: false, overrides: [] }],
  };
  const swapped = swapInstance(
    {
      variant: "secondary",
      values: { title: "Pro", price: "£9" },
      overrides: [
        { layer: "title", prop: "style.desktop.color", value: "red" },
        { layer: "cta", prop: "label", value: "Go" },
      ],
    },
    from,
    to,
  );
  // A layer of the same id that's another kind of block drops its overrides.
  const retyped = swapInstance(
    {
      variant: null,
      values: {},
      overrides: [{ layer: "card", prop: "style.desktop.gap", value: 4 }],
    },
    from,
    {
      ...to,
      tree: {
        ...to.tree,
        card: {
          ...(to.tree.card as PageContent[string]),
          type: { resolvedName: "Grid" },
        },
      },
    },
  );
  assert.equal(retyped.lost.overrides, 1);
  assert.deepEqual(swapped.instance, {
    component: "comp_2",
    variant: "v2",
    values: { title: "Pro" },
    overrides: [{ layer: "title", prop: "style.desktop.color", value: "red" }],
  });
  assert.deepEqual(swapped.lost, { variant: false, values: 1, overrides: 1 });
  const noVariant = swapInstance(
    { variant: "compact", values: {}, overrides: [] },
    from,
    to,
  );
  assert.equal(noVariant.instance.variant, null);
  assert.equal(noVariant.lost.variant, true);
});

test("a page's instances of a component come in its order, with their variants, up to the limit", () => {
  const instance = (
    component: string,
    variant: string | null,
    parent: string,
  ) => node("ComponentInstance", { component, variant }, parent);
  const page: PageContent = {
    ROOT: node("Page", {}, null, ["one", "box", "four"]),
    one: instance("comp_1", null, "ROOT"),
    box: {
      ...node("Stack", {}, "ROOT", ["two"]),
      linkedNodes: { slot: "three" },
    },
    two: instance("comp_1", "secondary", "box"),
    three: instance("comp_1", null, "box"),
    four: instance("comp_2", null, "ROOT"),
    loose: instance("comp_1", null, "nowhere"),
  };
  assert.deepEqual(instancesIn(page, "comp_1"), [
    { id: "one", variant: null },
    { id: "two", variant: "secondary" },
    { id: "three", variant: null },
  ]);
  assert.deepEqual(
    instancesIn(page, "comp_1", 2).map((each) => each.id),
    ["one", "two"],
  );
});

/* Components inside components (part B2) ---------------------------------- */

const instanceOf = (component: string, parent: string) =>
  node(
    "ComponentInstance",
    { component, variant: null, values: {}, overrides: [] },
    parent,
  );

/** A component whose main is a stack holding an instance of each of `holds`. */
const holder = (...holds: string[]): ComponentData => ({
  tree: {
    ROOT: node("Page", {}, null, ["box"]),
    box: node(
      "Stack",
      {},
      "ROOT",
      holds.map((_, index) => `in${index}`),
    ),
    ...Object.fromEntries(
      holds.map((id, index) => [`in${index}`, instanceOf(id, "box")]),
    ),
  },
  props: [],
  variants: [],
});

const pageWith = (component: string): PageContent => ({
  ROOT: node("Page", {}, null, ["inst"]),
  inst: instanceOf(component, "ROOT"),
});

const instancesLeft = (tree: PageContent) =>
  Object.values(tree).filter(
    (each) => each.type.resolvedName === "ComponentInstance",
  ).length;

test("an instance inside a component expands too, its layers' ids under the outer instance's", () => {
  const out = expandInstances(
    pageWith("outer"),
    new Map([
      ["outer", holder("c1")],
      ["c1", card()],
    ]),
    { drafts: false },
  );
  assert.equal(out.inst?.type.resolvedName, "Stack");
  assert.deepEqual(out.inst?.nodes, ["inst--in0"]);
  assert.equal(out["inst--in0"]?.type.resolvedName, "Stack");
  assert.equal(out["inst--in0"]?.parent, "inst");
  assert.deepEqual(out["inst--in0"]?.nodes, [
    "inst--in0--title",
    "inst--in0--cta",
  ]);
  assert.equal(out["inst--in0--title"]?.props.text, "Starter");
  assert.equal(instancesLeft(out), 0);
  assert.equal(pageContentSchema.safeParse(out).success, true);
});

test("a component met again inside itself, or nested too deep, is left out", () => {
  // A cycle the checks never let through, from data written some other way.
  const looped = expandInstances(
    pageWith("a"),
    new Map([
      ["a", holder("b")],
      ["b", holder("a")],
    ]),
    { drafts: false },
  );
  assert.equal(instancesLeft(looped), 0);
  assert.deepEqual(looped["inst--in0"]?.nodes, [], "the inner a goes");
  // c0 holds c1 holds … c7: five deep are drawn, the rest go.
  const chain = new Map(
    Array.from({ length: 8 }, (_, index) => [
      `c${index}`,
      holder(`c${index + 1}`),
    ]),
  );
  const deep = expandInstances(pageWith("c0"), chain, { drafts: false });
  const stacks = Object.values(deep).filter(
    (each) => each.type.resolvedName === "Stack",
  ).length;
  assert.equal(stacks, componentLimits.depth);
  assert.equal(instancesLeft(deep), 0);
});

test("past the limit of layers in all, an instance is left out", () => {
  const many = Math.ceil(componentLimits.expanded / 2) + 10;
  const big: ComponentData = {
    tree: {
      ROOT: node("Page", {}, null, ["box"]),
      box: node(
        "Stack",
        {},
        "ROOT",
        Array.from({ length: many }, (_, index) => `t${index}`),
      ),
      ...Object.fromEntries(
        Array.from({ length: many }, (_, index) => [
          `t${index}`,
          node("Text", { text: "x" }, "box"),
        ]),
      ),
    },
    props: [],
    variants: [],
  };
  const page: PageContent = {
    ROOT: node("Page", {}, null, ["one", "two"]),
    one: instanceOf("big", "ROOT"),
    two: instanceOf("big", "ROOT"),
  };
  const out = expandInstances(page, new Map([["big", big]]), {
    drafts: false,
  });
  assert.equal(out.one?.type.resolvedName, "Stack");
  assert.equal(out.two, undefined);
  assert.deepEqual(out.ROOT?.nodes, ["one"]);
});

test("an instance inside offers only whether it shows as a prop", () => {
  const inside = holder("c1").tree.in0;
  assert.ok(inside);
  assert.deepEqual(
    layerSettings(inside).map((each) => each.prop),
    ["hidden"],
  );
});

test("a variant can't swap which component a layer inside is an instance of", () => {
  const { tree, refused } = applyOverrides(holder("c1").tree, [
    { layer: "in0", prop: "component", value: "other" },
    { layer: "in0", prop: "variant", value: "secondary" },
  ]);
  assert.equal(tree.in0?.props.component, "c1");
  assert.equal(tree.in0?.props.variant, "secondary");
  assert.deepEqual(refused, [
    { layer: "in0", prop: "component", value: "other" },
  ]);
});

test("what holds what, and a set with all inside it through any chain", () => {
  const nesting = nestingOf([
    ["page-hero", [holder("button").tree, holder("badge").tree]],
    ["button", [holder("icon").tree]],
    ["badge", [null]],
    ["icon", [card().tree]],
  ]);
  assert.deepEqual(nesting.get("page-hero"), new Set(["button", "badge"]));
  assert.deepEqual(
    withNested(["page-hero"], (id) => nesting.get(id)),
    new Set(["page-hero", "button", "badge", "icon"]),
  );
});

test("a component can't hold itself, what holds it, or a chain deeper than the limit", () => {
  const nesting = nestingOf([
    ["a", [holder("b").tree]],
    ["b", [holder("c").tree]],
    ["c", [card().tree]],
    ["d", [card().tree]],
  ]);
  const names = (id: string) => id.toUpperCase();
  assert.match(nestingIssue("c", new Set(["c"]), nesting) ?? "", /itself/);
  assert.equal(
    nestingIssue("b", new Set(["a"]), nesting, names),
    "A holds B, so B can't hold it",
  );
  assert.equal(
    nestingIssue("c", new Set(["a"]), nesting, names),
    "A holds C inside another component, so C can't hold it",
  );
  assert.equal(nestingIssue("c", new Set(["d"]), nesting), null);
  // a → b → c → d is four deep; two more below d is six.
  const deeper = new Map(nesting);
  deeper.set("d", new Set(["e"]));
  deeper.set("e", new Set(["f"]));
  deeper.set("f", new Set());
  assert.match(
    nestingIssue("c", new Set(["d"]), deeper) ?? "",
    /5 deep at most.*would make 6/,
  );
  // Taking an instance out is always fine.
  assert.equal(nestingIssue("a", new Set(), nesting), null);
});
