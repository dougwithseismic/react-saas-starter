/*
 * Admin → Design's canvases as data (PRD 107): the Components columns and
 * their search, the use counts cards show (part A), and the Pages view's
 * screens, usage marks, page map and instances (part B), and how the map
 * names a component instance (PRD 78).
 */
import {
  type ComponentList,
  componentInstanceBlock,
  type DesignPage,
  type DesignRecord,
  type PageContent,
} from "@repo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  instanceContent,
  pageTop,
  rootBlocks,
} from "../src/features/design/instance";
import {
  blockUses,
  componentColumns,
  findPage,
  instanceCard,
  matchRecords,
  previewable,
  screenRoutes,
  shownOf,
  usesLabel,
  usesOf,
} from "../src/features/design/layout";
import {
  ancestorsOf,
  connector,
  insideCount,
  layoutMap,
  type MapNode,
  mapSize,
  nodeName,
  openAtFirst,
  routeTree,
  siteTree,
  treeOrder,
} from "../src/features/design/map-layout";
import { mapKey, useMapStore } from "../src/features/design/map-store";
import { designSearch } from "../src/features/design/search";

const record = (
  id: string,
  extra: Partial<DesignRecord> = {},
): DesignRecord => {
  const [kind, code] = id.split(/:(.*)/) as [DesignRecord["kind"], string];
  return {
    id,
    kind,
    name: code,
    code,
    group: "Kit",
    file: "packages/ui/src/index.tsx",
    line: 1,
    props: [],
    moreProps: 0,
    renders: [],
    uses: 0,
    ...extra,
  };
};

const records = [
  record("route:__root__", { name: "Root", code: "Root", group: "Root" }),
  record("route:/admin", {
    path: "/admin",
    parent: "route:__root__",
    group: "Admin",
    code: "AdminShell",
  }),
  record("route:/admin/users", {
    path: "/admin/users",
    parent: "route:/admin",
    group: "Admin",
    code: "AdminUsersPage",
    renders: ["ui:Button", "ui:Badge"],
  }),
  record("block:PricingPlans", {
    name: "Pricing plans",
    group: "Site sections",
  }),
  record("block:PageHero", { name: "Page hero", group: "Site sections" }),
  record("block:Page", { name: "Page", group: "Layout" }),
  record("ui:Button", { group: "Button", uses: 40 }),
  record("ui:Badge", { group: "Badge", uses: 1 }),
  // A feature component (PRD 108, part C1).
  record("feature:ListToolbar", { group: "Admin", uses: 25 }),
];

const page = (slug: string, extra: Partial<DesignPage> = {}): DesignPage => ({
  id: `page-${slug}`,
  slug,
  title: slug,
  path: slug === "home" ? "/" : `/${slug}`,
  part: false,
  status: "published",
  hasUnpublishedChanges: false,
  publishAt: null,
  unpublishAt: null,
  locked: false,
  password: false,
  experiments: 0,
  nodes: [],
  ...extra,
});

const node = (id: string, block: string, depth: number, label = null) => ({
  id,
  block,
  label,
  parent: depth ? "ROOT" : null,
  depth,
});

const pricing = page("pricing", {
  title: "Pricing",
  nodes: [
    node("ROOT", "Page", 0),
    node("hero", "PageHero", 1),
    node("a", "PricingPlans", 1),
    { ...node("b", "PricingPlans", 2), label: "Team plans" },
    node("c", "Retired", 1),
  ],
});

describe("the Components canvas", () => {
  it("draws a column per kind with its records in groups", () => {
    const columns = componentColumns(records);
    expect(columns.map((column) => [column.kind, column.total])).toEqual([
      ["route", 3],
      ["block", 3],
      ["ui", 2],
      ["feature", 1],
    ]);
    expect(columns[1]?.groups.map((group) => group.name)).toEqual([
      "Site sections",
      "Layout",
    ]);
    expect(
      componentColumns(records, "ui").map((column) => column.kind),
    ).toEqual(["ui"]);
  });

  it("searches names, code names, groups and files, and hides the rest", () => {
    expect(matchRecords(records, "  ")).toBeNull();
    expect([...(matchRecords(records, "pricing") ?? [])]).toEqual([
      "block:PricingPlans",
    ]);
    expect([...(matchRecords(records, "AdminUsers") ?? [])]).toEqual([
      "route:/admin/users",
    ]);
    const [, blocks, ui] = componentColumns(records);
    const matched = matchRecords(records, "pricing");
    expect(shownOf(blocks?.groups[0]?.records ?? [], matched)).toBe(1);
    expect(shownOf(ui?.groups[0]?.records ?? [], matched)).toBe(0);
    expect(shownOf(ui?.groups[0]?.records ?? [], null)).toBe(1);
  });

  it("searches far more than the starter's manifest well inside 100 ms", () => {
    const many = Array.from({ length: 1000 }, (_, index) =>
      record(`ui:Thing${index}`, { group: `Group ${index % 30}` }),
    );
    const start = performance.now();
    for (const q of ["t", "th", "thi", "thin", "thing9", "thing99"])
      matchRecords(many, q);
    expect((performance.now() - start) / 6).toBeLessThan(20);
  });
});

describe("use counts", () => {
  it("counts each placement, and the pages a block is on", () => {
    const uses = blockUses([pricing, page("home", { nodes: pricing.nodes })]);
    expect(uses.get("PricingPlans")).toEqual({ count: 4, pages: 2 });
    const byId = new Map(records.map((each) => [each.id, each]));
    expect(
      usesLabel(byId.get("block:PricingPlans") as DesignRecord, uses),
    ).toBe("4 uses on 2 pages");
    expect(
      usesLabel(byId.get("block:PageHero") as DesignRecord, new Map()),
    ).toBe("Not on a page");
    expect(usesLabel(byId.get("ui:Button") as DesignRecord, uses)).toBe(
      "In 40 files",
    );
    expect(usesLabel(byId.get("ui:Badge") as DesignRecord, uses)).toBe(
      "In 1 file",
    );
    expect(
      usesLabel(byId.get("feature:ListToolbar") as DesignRecord, uses),
    ).toBe("In 25 files");
    expect(
      usesLabel(byId.get("route:/admin/users") as DesignRecord, uses),
    ).toBe("Uses 2 components");
  });
});

describe("the Pages view (part B)", () => {
  const header = page("site-header", { title: "Header", part: true });
  const pages = [pricing, page("home", { title: "Home" }), header];

  it("opens the page or screen named, and nothing when it's gone", () => {
    expect(findPage("site:pricing", records, pages)).toEqual({
      kind: "site",
      page: pricing,
    });
    expect(findPage("route:/admin/users", records, pages)).toMatchObject({
      kind: "route",
      route: { id: "route:/admin/users" },
    });
    expect(findPage("site:gone", records, pages)).toBeNull();
    expect(findPage("block:PricingPlans", records, pages)).toBeNull();
    expect(findPage(undefined, records, pages)).toBeNull();
  });

  it("previews app screens at a fixed address that don't act when opened", () => {
    const screens = screenRoutes([
      ...records,
      record("route:/admin/forms", { path: "/admin/forms", group: "Admin" }),
      record("route:/admin/forms/", { path: "/admin/forms/", group: "Admin" }),
      // Admin → Pages draws previews of its own: never inside a preview.
      record("route:/admin/pages", { path: "/admin/pages", group: "Admin" }),
      record("route:/admin/pages/", { path: "/admin/pages/", group: "Admin" }),
      record("route:/admin/pages/$pageId", {
        path: "/admin/pages/$pageId",
        group: "Admin",
      }),
      record("route:/admin/pages/new", {
        path: "/admin/pages/new",
        group: "Admin",
      }),
      record("route:/admin/design", { path: "/admin/design", group: "Admin" }),
      record("route:/checkout", { path: "/checkout", group: "Store" }),
      record("route:/{signInDonePath}", {
        path: "/{signInDonePath}",
        group: "Sign-in",
      }),
      record("route:/account", { path: "/account", group: "Account" }),
    ]);
    expect(
      screens.map((group) => [
        group.name,
        group.routes.map((route) => route.path),
      ]),
    ).toEqual([
      // A layout with an index of its own is drawn by its index.
      ["Admin", ["/admin", "/admin/forms/", "/admin/users"]],
      ["Account", ["/account"]],
    ]);
    // Annotate (PRD 111, part B) opens only these: a checkout or the
    // design workspace never opens in a screen's frame.
    expect(previewable("/admin/users")).toBe(true);
    expect(previewable("/checkout")).toBe(false);
    expect(previewable("/admin/design")).toBe(false);
    expect(previewable("/admin/users/$userId")).toBe(false);
    expect(previewable("/admin/pages/new")).toBe(false);
  });

  it("finds every page and screen a component is on", () => {
    const home = page("home", {
      nodes: [node("ROOT", "Page", 0), node("x", "PageHero", 1)],
    });
    const plans = usesOf("block:PricingPlans", records, [pricing, home]);
    expect([...plans.pages]).toEqual(["page-pricing"]);
    expect(plans.screens.size).toBe(0);
    const hero = usesOf("block:PageHero", records, [pricing, home]);
    expect([...hero.pages]).toEqual(["page-pricing", "page-home"]);
    const button = usesOf("ui:Button", records, [pricing]);
    expect([...button.screens]).toEqual(["route:/admin/users"]);
    expect(button.pages.size).toBe(0);
  });
});

describe("the page map", () => {
  const byId = new Map(records.map((each) => [each.id, each]));
  // ROOT → hero, a → b (renamed), c (not in the manifest)
  const nested = page("pricing", {
    nodes: [
      node("ROOT", "Page", 0),
      node("hero", "PageHero", 1),
      node("a", "PricingPlans", 1),
      { ...node("b", "PricingPlans", 2), parent: "a", label: "Team plans" },
      node("c", "Retired", 1),
    ],
  });

  it("draws a site page's blocks as its layers, a block used twice twice", () => {
    const tree = siteTree(nested, byId);
    expect(tree.roots).toEqual(["hero", "a", "c"]);
    expect(tree.nodes.get("a")?.children).toEqual(["b"]);
    expect(tree.nodes.get("b")).toMatchObject({ parent: "a", depth: 1 });
    // One record, drawn for each placement.
    expect(tree.nodes.get("b")?.record).toBe(tree.nodes.get("a")?.record);
    expect(nodeName(tree.nodes.get("b") as MapNode)).toBe("Team plans");
    expect(nodeName(tree.nodes.get("a") as MapNode)).toBe("Pricing plans");
    expect(tree.nodes.get("c")?.record).toBeNull();
    expect(nodeName(tree.nodes.get("c") as MapNode)).toBe("Retired");
    expect(treeOrder(tree).map((each) => each.id)).toEqual([
      "hero",
      "a",
      "b",
      "c",
    ]);
    expect(ancestorsOf(tree, "b")).toEqual(["a"]);
    expect(insideCount(tree, "a")).toBe(1);
    expect([...openAtFirst(tree)]).toEqual(["a"]);
  });

  it("names a component instance for its component, never as a missing block", () => {
    const withInstances = page("about", {
      nodes: [
        node("ROOT", "Page", 0),
        {
          ...node("stat", componentInstanceBlock, 1),
          component: { id: "component_stat", variant: "big" },
        },
        {
          ...node("plain", componentInstanceBlock, 1),
          component: { id: "component_stat", variant: null },
        },
        {
          ...node("gone", componentInstanceBlock, 1),
          component: { id: "component_gone", variant: null },
        },
        node("bare", componentInstanceBlock, 1),
        {
          ...node("named", componentInstanceBlock, 1),
          label: "Our numbers",
          component: { id: "component_stat", variant: null },
        },
      ],
    });
    const components = [
      {
        id: "component_stat",
        name: "Stat card",
        variants: [{ id: "big", name: "Big", overrides: [], draft: false }],
      },
    ] as unknown as ComponentList["components"];
    // Even were the manifest to list the block, an instance isn't drawn
    // from its record.
    const listed = new Map(byId).set(
      `block:${componentInstanceBlock}`,
      record(`block:${componentInstanceBlock}`),
    );
    const tree = siteTree(withInstances, listed, components);
    const drawn = treeOrder(tree);
    expect(drawn.map((each) => [each.record, nodeName(each)])).toEqual([
      [null, "Component · Stat card · Big"],
      [null, "Component · Stat card"],
      [null, "Component (deleted)"],
      [null, "Component (deleted)"],
      // A renamed layer keeps its name.
      [null, "Our numbers"],
    ]);
    expect(drawn.map((each) => each.instance?.edit ?? null)).toEqual([
      { component: "component_stat", variant: "big" },
      { component: "component_stat" },
      null,
      null,
      { component: "component_stat" },
    ]);
    // Before the list loads, it says no more than it knows.
    expect(
      treeOrder(siteTree(withInstances, byId)).map((each) => nodeName(each)),
    ).toEqual([
      "Component",
      "Component",
      "Component",
      "Component",
      "Our numbers",
    ]);
    // Other blocks aren't instances.
    expect(
      treeOrder(siteTree(nested, byId, components)).some(
        (each) => each.instance,
      ),
    ).toBe(false);
    // A variant since deleted shows as Default: no variant named.
    expect(
      instanceCard({ component: "component_stat", variant: "old" }, components),
    ).toEqual({
      title: "Component · Stat card",
      variant: null,
      edit: { component: "component_stat" },
    });
  });

  it("draws an app screen's UI kit components, once each", () => {
    const route = record("route:/x", {
      path: "/x",
      renders: ["ui:Button", "ui:Badge", "ui:Button", "ui:Gone"],
    });
    const tree = routeTree(route, byId);
    expect(tree.roots).toEqual(["ui:Button", "ui:Badge", "ui:Gone"]);
    expect(tree.nodes.get("ui:Gone")).toMatchObject({
      code: "Gone",
      record: null,
    });
  });

  it("lays the page out left to right: a parent level with its first child", () => {
    const tree = siteTree(nested, byId);
    const {
      page: pageBox,
      boxes,
      width,
      height,
    } = layoutMap(tree, new Set(["a"]));
    const { card, gapX, gapY } = mapSize;
    expect(pageBox).toMatchObject({ x: 0, y: 0 });
    const first = mapSize.page.w + gapX;
    expect(boxes.get("hero")).toMatchObject({ x: first, y: 0 });
    expect(boxes.get("a")).toMatchObject({ x: first, y: card.h + gapY });
    expect(boxes.get("b")).toMatchObject({
      x: first + card.w + gapX,
      y: card.h + gapY,
    });
    expect(boxes.get("c")).toMatchObject({ x: first, y: 2 * (card.h + gapY) });
    expect(width).toBe(first + 2 * card.w + gapX);
    expect(height).toBe(2 * (card.h + gapY) + card.h);
    // Closed, what's inside isn't drawn.
    expect(layoutMap(tree, new Set()).boxes.has("b")).toBe(false);
  });

  it("keeps a moved card where it was put, and the canvas grows to hold it", () => {
    const tree = siteTree(nested, byId);
    const layout = layoutMap(tree, new Set(), { c: { x: 2000, y: 1500 } });
    expect(layout.boxes.get("c")).toMatchObject({ x: 2000, y: 1500 });
    expect(layout.width).toBe(2000 + mapSize.card.w);
    expect(layout.height).toBe(1500 + mapSize.card.h);
  });

  it("joins a card to its parent with an elbow, or a curve when moved behind it", () => {
    const from = { x: 0, y: 0, w: 100, h: 100 };
    expect(connector(from, { x: 200, y: 0, w: 100, h: 100 })).toBe(
      "M 100 50 H 200",
    );
    const elbow = connector(from, { x: 200, y: 300, w: 100, h: 100 });
    expect(elbow.startsWith("M 100 50 H 140 Q 150 50 150 60 V 340")).toBe(true);
    expect(elbow.endsWith("H 200")).toBe(true);
    expect(connector(from, { x: 50, y: 300, w: 100, h: 100 })).toMatch(
      /^M 100 50 C /,
    );
  });
});

describe("an instance", () => {
  const block = (
    resolvedName: string,
    parent: string | null,
    nodes: string[] = [],
    extra: Record<string, unknown> = {},
  ) => ({
    type: { resolvedName },
    isCanvas: nodes.length > 0,
    props: { name: resolvedName },
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
    ...extra,
  });
  const content = {
    ROOT: block("Page", null, ["hero", "faq"], {
      props: { background: "#000000" },
    }),
    hero: block("Section", "ROOT", ["stack"], { hidden: true }),
    stack: block("Stack", "hero", ["title", "gone"]),
    title: block("Text", "stack"),
    faq: block("Columns", "ROOT", [], {
      linkedNodes: { left: "col-a", right: "col-b" },
    }),
    "col-a": block("Column", "faq", ["q1"]),
    "col-b": block("Column", "faq", ["q2"]),
    q1: block("Text", "col-a"),
    q2: block("Split", "col-b", [], {
      hidden: true,
      linkedNodes: { a: "arm-a" },
    }),
    "arm-a": block("Stack", "q2", ["q3"]),
    q3: block("Text", "arm-a", [], { hidden: true }),
  } as unknown as PageContent;

  it("is the whole page for the root, and nothing for a node it hasn't got", () => {
    expect(instanceContent(content, "ROOT")).toBe(content);
    expect(instanceContent(content, "nope")).toBeNull();
    // From the address: what every object has isn't one of the page's nodes.
    for (const inherited of ["__proto__", "constructor", "toString"])
      expect(instanceContent(content, inherited)).toBeNull();
    const rootless = { ...content } as Record<string, unknown>;
    delete rootless.ROOT;
    expect(instanceContent(rootless as PageContent, "ROOT")).toBeNull();
  });

  it("copies the block and what's inside it, inside what it sits in, with the rest left out", () => {
    const out = instanceContent(content, "stack") as PageContent;
    expect(Object.keys(out).sort()).toEqual(
      ["ROOT", "hero", "stack", "title"].sort(),
    );
    // The page's look stays; it holds only the way down.
    expect(out.ROOT?.props).toEqual({ background: "#000000" });
    expect(out.ROOT?.nodes).toEqual(["hero"]);
    // What it's in is shown even when the page hides it.
    expect(out.hero).toMatchObject({ nodes: ["stack"], hidden: false });
    // A child the page has lost is dropped.
    expect(out.stack?.nodes).toEqual(["title"]);
    expect(out.stack?.parent).toBe("hero");
  });

  it("keeps a linked canvas beside its own empty, and a split test's arms whole", () => {
    const out = instanceContent(content, "q2") as PageContent;
    expect(out.faq).toMatchObject({
      nodes: [],
      linkedNodes: { left: "col-a", right: "col-b" },
    });
    expect(out["col-a"]?.nodes).toEqual([]);
    expect(out.q1).toBeUndefined();
    expect(out["col-b"]?.nodes).toEqual(["q2"]);
    // The node is shown; what's hidden inside it stays hidden.
    expect(out.q2).toMatchObject({
      hidden: false,
      linkedNodes: { a: "arm-a" },
    });
    expect(out["arm-a"]?.nodes).toEqual(["q3"]);
    expect(out.q3?.hidden).toBe(true);
  });

  it("takes the top of a page: its first blocks, all that's inside them, and nothing below", () => {
    expect(rootBlocks(content)).toBe(2);
    const first = pageTop(content, 1);
    expect(first.ROOT?.nodes).toEqual(["hero"]);
    expect(first.ROOT?.props).toEqual({ background: "#000000" });
    expect(Object.keys(first).sort()).toEqual(
      ["ROOT", "hero", "stack", "title"].sort(),
    );
    // As the page has it: hidden stays hidden here.
    expect(first.hero?.hidden).toBe(true);
    const both = pageTop(content, 5);
    expect(both.ROOT?.nodes).toEqual(["hero", "faq"]);
    // Linked canvases come along, a split test's arms too.
    for (const id of ["col-a", "col-b", "q1", "q2", "arm-a", "q3"])
      expect(both[id]).toBe(content[id]);
    // A block the root names but the page has lost isn't drawn.
    const lost = {
      ...content,
      ROOT: { ...content.ROOT, nodes: ["gone", "faq"] },
    } as unknown as PageContent;
    expect(pageTop(lost, 1).ROOT?.nodes).toEqual(["faq"]);
  });

  it("sits on the page itself when its parents don't reach the root", () => {
    const cut = {
      ...content,
      orphan: block("Text", "missing"),
    } as unknown as PageContent;
    const out = instanceContent(cut, "orphan") as PageContent;
    expect(out.ROOT?.nodes).toEqual(["orphan"]);
    expect(out.orphan?.parent).toBe("ROOT");
  });
});

describe("the address", () => {
  it("cuts a long search to the box's 100 characters, and drops what isn't a search", () => {
    const long = "a".repeat(140);
    expect(designSearch.parse({ q: long }).q).toBe("a".repeat(100));
    expect(designSearch.parse({ q: "Pricing " }).q).toBe("Pricing ");
    expect(designSearch.parse({ q: 42, view: "graph", kind: "ui" })).toEqual({
      q: undefined,
      view: undefined,
      kind: "ui",
      page: undefined,
    });
  });

  it("keeps the pages view's layout, folder, usage and the map's page and block", () => {
    expect(
      designSearch.parse({
        view: "pages",
        layout: "grid",
        folder: "blog",
        uses: "block:PricingPlans",
        page: "site:pricing",
        node: "plans",
      }),
    ).toMatchObject({
      layout: "grid",
      folder: "blog",
      uses: "block:PricingPlans",
      page: "site:pricing",
      node: "plans",
    });
    expect(
      designSearch.parse({ layout: "table", node: "x".repeat(301) }),
    ).toMatchObject({ layout: undefined, node: undefined });
  });
});

describe("where cards were moved", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is kept per admin and page until Reset layout, the fifty moved on last", () => {
    useMapStore.setState({ layouts: {} });
    const clock = vi.spyOn(Date, "now");
    const key = mapKey("user_1", "site:pricing");
    expect(key).toBe("user_1|site:pricing");
    expect(mapKey(undefined, "site:pricing")).toBe("anyone|site:pricing");
    const { move, reset } = useMapStore.getState();
    clock.mockReturnValue(2_005.5);
    move(key, "plans", { x: 10.4, y: 20.6 });
    expect(useMapStore.getState().layouts[key]?.moved).toEqual({
      plans: { x: 10, y: 21 },
    });
    // Sixty more, each at its own time, out of the order they're stored in.
    const movedAt = (at: number) => 2_000 + ((at * 37) % 60);
    for (let at = 0; at < 60; at += 1) {
      clock.mockReturnValue(movedAt(at));
      move(`user_1|page-${at}`, "a", { x: 0, y: 0 });
    }
    const kept = () => Object.keys(useMapStore.getState().layouts).sort();
    const latest = Array.from({ length: 60 }, (_, at) => at)
      .filter((at) => movedAt(at) >= 2_010)
      .map((at) => `user_1|page-${at}`);
    // The eleven moved on longest ago are gone, Pricing among them.
    expect(kept()).toEqual(latest.sort());
    // Moved on again, a page is kept, and the oldest left goes instead.
    expect(movedAt(10)).toBe(2_010);
    clock.mockReturnValue(3_000);
    move(key, "plans", { x: 0, y: 0 });
    expect(kept()).toContain(key);
    expect(kept()).not.toContain("user_1|page-10");
    expect(kept()).toHaveLength(50);
    reset("user_1|page-59");
    expect(useMapStore.getState().layouts["user_1|page-59"]).toBeUndefined();
  });
});
