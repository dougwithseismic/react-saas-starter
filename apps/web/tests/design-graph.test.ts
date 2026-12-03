/*
 * Admin → Design's Map as data (PRD 107, part C): the graph of every page,
 * block, route and component, its "renders" and "links to" edges, where
 * nodes sit, which draw live, and the layout kept per admin.
 */
import type { DesignPage, DesignRecord } from "@repo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildGraph,
  edgePath,
  edgeShown,
  edgesPath,
  graphLiveLimit,
  graphSize,
  joinedTo,
  layoutGraph,
  liveNodes,
  matchGraph,
  movedLayout,
  startView,
} from "../src/features/design/graph-layout";
import { graphKey, useMapStore } from "../src/features/design/map-store";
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
  }),
  record("route:/admin/", {
    path: "/admin/",
    parent: "route:/admin",
    group: "Admin",
    links: ["route:/admin/users"],
  }),
  record("route:/admin/users", {
    path: "/admin/users",
    parent: "route:/admin",
    group: "Admin",
    renders: ["ui:Button", "ui:Badge", "feature:ListToolbar", "ui:Gone"],
    links: ["route:/admin/", "route:/admin/users"],
  }),
  record("route:/sign-in", {
    path: "/sign-in",
    parent: "route:__root__",
    group: "Account",
    renders: ["ui:Button"],
  }),
  record("block:PricingPlans", { name: "Pricing plans", group: "Sections" }),
  record("block:PageHero", { name: "Page hero", group: "Sections" }),
  record("block:Page", { name: "Page", group: "Layout" }),
  record("ui:Button", { group: "Button", uses: 40 }),
  record("ui:Badge", { group: "Badge", uses: 1 }),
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

const node = (id: string, block: string, depth: number) => ({
  id,
  block,
  label: null,
  parent: depth ? "ROOT" : null,
  depth,
});

const pages = [
  page("pricing", {
    title: "Pricing",
    nodes: [
      node("ROOT", "Page", 0),
      node("hero", "PageHero", 1),
      node("a", "PricingPlans", 1),
      node("b", "PricingPlans", 2),
      node("c", "Retired", 1),
    ],
    links: ["/", "/sign-in", "/admin", "/nowhere", "/pricing"],
  }),
  page("home", { title: "Home", links: ["/pricing"] }),
  page("header", {
    title: "Header",
    part: true,
    path: "/header",
    links: ["/pricing", "/"],
  }),
];

describe("the graph", () => {
  const graph = buildGraph(records, pages);
  const edges = (kind: "renders" | "links") =>
    graph.edges
      .filter((edge) => edge.kind === kind)
      .map((edge) => `${edge.from} > ${edge.to}`)
      .sort();

  it("has a column per kind: pages, blocks, layouts, screens, features, the UI kit", () => {
    expect(graph.columns.map((column) => [column.title, column.ids])).toEqual([
      ["Site pages", ["site:home", "site:pricing", "site:header"]],
      ["Site blocks", ["block:PricingPlans", "block:PageHero", "block:Page"]],
      ["Layouts", ["route:__root__", "route:/admin"]],
      [
        "App screens",
        ["route:/admin/", "route:/admin/users", "route:/sign-in"],
      ],
      ["Feature components", ["feature:ListToolbar"]],
      ["UI kit", ["ui:Button", "ui:Badge"]],
    ]);
    expect(graph.nodes.get("site:header")?.detail).toBe("Every page");
    expect(graph.nodes.get("site:pricing")?.page?.id).toBe("page-pricing");
    expect(graph.nodes.get("ui:Button")?.record?.uses).toBe(40);
  });

  it("puts the screens a preview can draw first, with the address it draws", () => {
    const signIn = records.filter((item) => item.id === "route:/sign-in");
    const rest = records.filter((item) => item.id !== "route:/sign-in");
    const reordered = buildGraph([...signIn, ...rest], pages);
    expect(
      reordered.columns.find((column) => column.kind === "screen")?.ids,
    ).toEqual(["route:/admin/", "route:/admin/users", "route:/sign-in"]);
    expect(graph.nodes.get("route:/admin/users")?.screen).toBe("/admin/users");
    // Sign-in draws signed out, so the Map can't draw it inside the admin.
    expect(graph.nodes.get("route:/sign-in")?.screen).toBeNull();
    expect(graph.nodes.get("ui:Button")?.screen).toBeNull();
  });

  it("joins what renders what: a page's blocks, a layout's routes, a route's components", () => {
    expect(edges("renders")).toEqual(
      [
        // Its blocks, each once, the page's own root and an unknown block left out.
        "site:pricing > block:PageHero",
        "site:pricing > block:PricingPlans",
        "route:__root__ > route:/admin",
        "route:__root__ > route:/sign-in",
        "route:/admin > route:/admin/",
        "route:/admin > route:/admin/users",
        "route:/admin/users > ui:Button",
        "route:/admin/users > ui:Badge",
        "route:/admin/users > feature:ListToolbar",
        "route:/sign-in > ui:Button",
      ].sort(),
    );
  });

  it("joins what links where: a page to a page or a screen, a route to a route, never itself", () => {
    expect(edges("links")).toEqual(
      [
        "site:pricing > site:home",
        "site:pricing > route:/sign-in",
        // A link to a layout's address lands on its index.
        "site:pricing > route:/admin/",
        "site:home > site:pricing",
        "site:header > site:pricing",
        "site:header > site:home",
        "route:/admin/ > route:/admin/users",
        "route:/admin/users > route:/admin/",
      ].sort(),
    );
  });

  it("draws the site or the app alone, with only the edges inside it", () => {
    const site = buildGraph(records, pages, "site");
    expect(site.columns.map((column) => column.kind)).toEqual([
      "page",
      "block",
    ]);
    expect(site.edges.some((edge) => edge.to.startsWith("route:"))).toBe(false);
    const app = buildGraph(records, pages, "app");
    expect(app.columns.map((column) => column.kind)).toEqual([
      "layout",
      "screen",
      "feature",
      "ui",
    ]);
    expect(app.nodes.has("site:home")).toBe(false);
    expect(app.edges).toEqual(
      graph.edges.filter(
        (edge) => app.nodes.has(edge.from) && app.nodes.has(edge.to),
      ),
    );
  });

  it("searches records as Components does, and pages by title and address", () => {
    expect(matchGraph(graph, "")).toBeNull();
    expect([...(matchGraph(graph, "pricing") ?? [])].sort()).toEqual([
      "block:PricingPlans",
      "site:pricing",
    ]);
    expect([...(matchGraph(graph, "every page") ?? [])]).toEqual([
      "site:header",
    ]);
  });

  it("lights the selected node and those joined to it by the lines shown", () => {
    expect(
      [...joinedTo(graph.edges, "route:/sign-in", edgeShown(undefined))].sort(),
    ).toEqual([
      "route:/sign-in",
      "route:__root__",
      "site:pricing",
      "ui:Button",
    ]);
    expect([
      ...joinedTo(graph.edges, "route:/sign-in", edgeShown("links")),
    ]).toEqual(["route:/sign-in", "site:pricing"]);
    expect(graph.edges.filter(edgeShown("none"))).toEqual([]);
  });
});

describe("where nodes sit", () => {
  // A product the size of the starter's: hundreds of nodes.
  const many = [
    ...records,
    ...Array.from({ length: 400 }, (_, at) => record(`ui:Kit${at}`)),
    ...Array.from({ length: 120 }, (_, at) =>
      record(`route:/screen-${at}`, {
        path: `/screen-${at}`,
        parent: "route:__root__",
      }),
    ),
  ];
  const big = layoutGraph(buildGraph(many, pages));

  it("lays each kind out in its own column, as wide as a screen", () => {
    for (const [index, column] of big.columns.entries()) {
      const next = big.columns[index + 1];
      if (next)
        expect(next.x).toBe(column.x + column.width + graphSize.columnGap);
      for (const id of column.ids) {
        const box = big.boxes.get(id);
        expect(box?.x).toBeGreaterThanOrEqual(column.x);
        expect((box?.x ?? 0) + (box?.w ?? 0)).toBeLessThanOrEqual(
          column.x + column.width,
        );
        expect(box?.y).toBeGreaterThanOrEqual(graphSize.heading);
      }
    }
    const ratio = big.width / big.height;
    expect(ratio).toBeGreaterThan(1.1);
    expect(ratio).toBeLessThan(2.4);
  });

  it("keeps a moved node where it was put, and leaves every other box as it was", () => {
    const moved = movedLayout(big, {
      "ui:Kit3": { x: big.width + 500, y: -40 },
    });
    expect(moved.boxes.get("ui:Kit3")).toMatchObject({
      x: big.width + 500,
      y: -40,
    });
    expect(moved.boxes.get("ui:Kit4")).toBe(big.boxes.get("ui:Kit4"));
    expect(moved.width).toBe(big.width + 500 + graphSize.card.w);
    expect(movedLayout(big, {})).toBe(big);
    expect(movedLayout(big, { gone: { x: 1, y: 1 } }).boxes.has("gone")).toBe(
      false,
    );
  });

  it("curves a line to the right, or out to the left when it goes back", () => {
    const from = { x: 0, y: 0, w: 100, h: 50 };
    expect(edgePath(from, { x: 400, y: 100, w: 100, h: 50 })).toBe(
      "M100 25C250 25 250 125 400 125",
    );
    expect(edgePath(from, { x: 0, y: 200, w: 100, h: 50 })).toBe(
      "M0 25C-90 25 -90 225 0 225",
    );
  });

  it("draws every line of a kind as one path", () => {
    const graph = buildGraph(records, pages);
    const layout = layoutGraph(graph);
    const all = edgesPath(graph.edges, layout.boxes);
    expect(all.count).toBe(graph.edges.length);
    expect(all.d.match(/M/g)).toHaveLength(graph.edges.length);
    const links = edgesPath(graph.edges, layout.boxes, edgeShown("links"));
    expect(links.count).toBe(8);
  });
});

describe("drawing live", () => {
  const big = layoutGraph(
    buildGraph(
      Array.from({ length: 600 }, (_, at) => record(`ui:Kit${at}`)),
      [],
    ),
  );
  const desktop = { width: 1280, height: 720 };
  const phone = { width: 390, height: 620 };

  it("draws no node far out, or with more than thirty in view", () => {
    expect(liveNodes(big.boxes, { x: 0, y: 0, zoom: 30 }, desktop)).toBeNull();
    expect(liveNodes(big.boxes, { x: 0, y: 0, zoom: 36 }, desktop)).toBeNull();
    expect(
      liveNodes(big.boxes, { x: 0, y: 0, zoom: 100 }, { width: 0, height: 0 }),
    ).toBeNull();
  });

  it("draws those in view and a little around it, zoomed in", () => {
    const live = liveNodes(big.boxes, { x: 0, y: 0, zoom: 100 }, desktop);
    expect(live).not.toBeNull();
    const first = big.columns[0]?.ids[0] ?? "";
    expect(live?.has(first)).toBe(true);
    // Not the far end of the canvas.
    expect(live?.has("ui:Kit599")).toBe(false);
    expect(live?.size).toBeLessThan(graphLiveLimit * 3);
  });

  it("opens at the top left, zoomed so it draws live, on a desktop and a phone", () => {
    for (const size of [desktop, phone, { width: 2560, height: 1300 }]) {
      const view = startView(size);
      expect(view.zoom).toBeGreaterThanOrEqual(35);
      expect(view.zoom).toBeLessThanOrEqual(200);
      expect(liveNodes(big.boxes, view, size)).not.toBeNull();
    }
  });
});

describe("the Map's address", () => {
  it("keeps the scope, the lines and the node, and drops what isn't one", () => {
    expect(
      designSearch.parse({
        view: "map",
        scope: "app",
        edges: "links",
        node: "route:/admin/users",
      }),
    ).toMatchObject({
      view: "map",
      scope: "app",
      edges: "links",
      node: "route:/admin/users",
    });
    expect(designSearch.parse({ scope: "all", edges: "both" })).toMatchObject({
      scope: undefined,
      edges: undefined,
    });
  });
});

describe("the layout kept per admin", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps moved nodes and the view for each scope, Reset layout putting the nodes back", () => {
    useMapStore.setState({ layouts: {} });
    // Beside the page maps' layouts, never one of them.
    const key = graphKey("user_1", "app");
    expect(key).toBe("user_1|graph:app");
    expect(graphKey(undefined)).toBe("anyone|graph:all");
    const { move, look, reset } = useMapStore.getState();
    move(key, "ui:Button", { x: 10.4, y: 20.6 });
    look(key, { x: 1.2, y: -3.7, zoom: 62.345 });
    expect(useMapStore.getState().layouts[key]).toMatchObject({
      moved: { "ui:Button": { x: 10, y: 21 } },
      view: { x: 1, y: -4, zoom: 62.35 },
    });
    reset(key);
    expect(useMapStore.getState().layouts[key]).toMatchObject({
      moved: {},
      view: { x: 1, y: -4, zoom: 62.35 },
    });
  });

  it("forgets the maps used longest ago, keeping fifty", () => {
    useMapStore.setState({ layouts: {} });
    const clock = vi.spyOn(Date, "now");
    for (let at = 0; at < 60; at += 1) {
      clock.mockReturnValue(1_000 + at);
      useMapStore
        .getState()
        .look(graphKey(`user_${at}`), { x: 0, y: 0, zoom: 50 });
    }
    const kept = Object.keys(useMapStore.getState().layouts);
    expect(kept).toHaveLength(50);
    expect(kept).not.toContain("user_9|graph:all");
    expect(kept).toContain("user_10|graph:all");
  });
});
