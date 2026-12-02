/*
 * Admin → Design's canvases as data (PRD 107, part A): the Components
 * columns and their search, the use counts cards show, and what the Pages
 * view draws for a site page and an app route.
 */
import type { DesignPage, DesignRecord } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  blockUses,
  componentColumns,
  matchRecords,
  pageOptions,
  pickPage,
  routeParents,
  shownOf,
  siteBlocks,
  usesLabel,
} from "../src/features/design/layout";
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
      usesLabel(byId.get("route:/admin/users") as DesignRecord, uses),
    ).toBe("Uses 2 components");
  });
});

describe("the Pages view", () => {
  const byId = new Map(records.map((each) => [each.id, each]));
  const header = page("site-header", { title: "Header", part: true });
  const pages = [pricing, page("home", { title: "Home" }), header];

  it("lists site pages, the header and footer, then routes with an address", () => {
    const options = pageOptions(records, pages);
    expect(options.site.map((option) => option.value)).toEqual([
      "site:pricing",
      "site:home",
    ]);
    expect(options.parts).toEqual([
      { value: "site:site-header", label: "Header" },
    ]);
    expect(options.routes.map((option) => option.value)).toEqual([
      "route:/admin",
      "route:/admin/users",
    ]);
  });

  it("draws the page named, else the home page, else the app's home route", () => {
    expect(pickPage("site:pricing", records, pages)).toEqual({
      kind: "site",
      page: pricing,
    });
    expect(pickPage("route:/admin/users", records, pages)).toMatchObject({
      kind: "route",
      route: { id: "route:/admin/users" },
    });
    expect(pickPage("site:gone", records, pages)).toMatchObject({
      kind: "site",
      page: { slug: "home" },
    });
    expect(pickPage(undefined, records, [])).toBeNull();
  });

  it("draws a block used twice twice, under the page, keeping renamed layers", () => {
    const drawn = siteBlocks(pricing, byId);
    expect(drawn.map((block) => [block.key, block.block, block.depth])).toEqual(
      [
        ["hero", "PageHero", 0],
        ["a", "PricingPlans", 0],
        ["b", "PricingPlans", 1],
        ["c", "Retired", 0],
      ],
    );
    // One record, drawn under each placement.
    expect(drawn[1]?.record).toBe(drawn[2]?.record);
    expect(drawn[2]?.label).toBe("Team plans");
    expect(drawn[3]?.record).toBeNull();
  });

  it("finds a route's parents, outermost first", () => {
    expect(
      routeParents(byId.get("route:/admin/users") as DesignRecord, byId).map(
        (parent) => parent.id,
      ),
    ).toEqual(["route:__root__", "route:/admin"]);
  });
});

describe("the address", () => {
  it("cuts a long search to the box's 100 characters, and drops what isn't a search", () => {
    const long = "a".repeat(140);
    expect(designSearch.parse({ q: long }).q).toBe("a".repeat(100));
    expect(designSearch.parse({ q: "Pricing " }).q).toBe("Pricing ");
    expect(designSearch.parse({ q: 42, view: "map", kind: "ui" })).toEqual({
      q: undefined,
      view: undefined,
      kind: "ui",
      page: undefined,
    });
  });
});
