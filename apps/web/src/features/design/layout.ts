/*
 * Admin → Design's canvases as plain data (PRD 107): the Components
 * canvas's columns and groups, the use counts its cards show, the pages the
 * Pages view can draw, and what each one draws. Tested on their own in
 * tests/design.test.ts.
 */
import {
  type DesignKind,
  type DesignPage,
  type DesignRecord,
  designKinds,
  designRecordMatches,
} from "@repo/contracts";

export type DesignGroup = { name: string; records: DesignRecord[] };
export type DesignColumn = {
  kind: DesignKind;
  /** Its records in groups, in the manifest's order. */
  groups: DesignGroup[];
  total: number;
};

/**
 * A column per kind (or the one picked), every record in its group. The
 * search hides cards rather than removing them, so typing never redraws the
 * canvas.
 */
export function componentColumns(
  records: readonly DesignRecord[],
  kind?: DesignKind,
): DesignColumn[] {
  return designKinds
    .filter((each) => !kind || each === kind)
    .map((each) => {
      const groups = new Map<string, DesignRecord[]>();
      let total = 0;
      for (const record of records) {
        if (record.kind !== each) continue;
        total += 1;
        const group = groups.get(record.group);
        if (group) group.push(record);
        else groups.set(record.group, [record]);
      }
      return {
        kind: each,
        total,
        groups: [...groups].map(([name, list]) => ({ name, records: list })),
      };
    });
}

/** The ids a search matches, or null with nothing typed. */
export function matchRecords(
  records: readonly DesignRecord[],
  query: string | undefined,
): ReadonlySet<string> | null {
  const q = query?.trim() ?? "";
  if (!q) return null;
  const matched = new Set<string>();
  for (const record of records)
    if (designRecordMatches(record, q)) matched.add(record.id);
  return matched;
}

/** How many of `records` the search shows. */
export function shownOf(
  records: readonly DesignRecord[],
  matched: ReadonlySet<string> | null,
) {
  if (!matched) return records.length;
  let shown = 0;
  for (const record of records) if (matched.has(record.id)) shown += 1;
  return shown;
}

/** How often each block is placed across the site's pages, and on how many. */
export function blockUses(pages: readonly DesignPage[]) {
  const uses = new Map<string, { count: number; pages: number }>();
  for (const page of pages) {
    const seen = new Set<string>();
    for (const node of page.nodes) {
      const use = uses.get(node.block) ?? { count: 0, pages: 0 };
      use.count += 1;
      if (!seen.has(node.block)) use.pages += 1;
      seen.add(node.block);
      uses.set(node.block, use);
    }
  }
  return uses;
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** The use count a card shows. */
export function usesLabel(
  record: DesignRecord,
  uses: ReadonlyMap<string, { count: number; pages: number }>,
) {
  if (record.kind === "ui")
    return record.uses ? `In ${plural(record.uses, "file")}` : "Not used yet";
  if (record.kind === "block") {
    const use = uses.get(record.code);
    if (!use) return "Not on a page";
    return `${plural(use.count, "use")} on ${plural(use.pages, "page")}`;
  }
  return record.renders.length
    ? `Uses ${plural(record.renders.length, "component")}`
    : "Uses no UI kit";
}

export type PageOption = { value: string; label: string };

/** The site's pages, then its header and footer, then the app's routes. */
export function pageOptions(
  records: readonly DesignRecord[],
  pages: readonly DesignPage[],
) {
  const site = (page: DesignPage): PageOption => ({
    value: `site:${page.slug}`,
    label: `${page.title} · ${page.path}`,
  });
  return {
    site: pages.filter((page) => !page.part).map(site),
    parts: pages
      .filter((page) => page.part)
      .map((page) => ({ value: `site:${page.slug}`, label: page.title })),
    routes: records
      .filter((record) => record.kind === "route" && record.path)
      .map((record) => ({
        value: record.id,
        label: `${record.path} · ${record.code}`,
      })),
  };
}

export type DrawnPage =
  | { kind: "site"; page: DesignPage }
  | { kind: "route"; route: DesignRecord };

/**
 * The page a `page` value names, or the first one: the home page, then any
 * site page, then the app's own home route.
 */
export function pickPage(
  value: string | undefined,
  records: readonly DesignRecord[],
  pages: readonly DesignPage[],
): DrawnPage | null {
  const route = (id: string) => {
    const found = records.find(
      (record) => record.kind === "route" && record.id === id,
    );
    return found ? ({ kind: "route", route: found } as const) : null;
  };
  if (value?.startsWith("site:")) {
    const page = pages.find((each) => `site:${each.slug}` === value);
    if (page) return { kind: "site", page };
  } else if (value) {
    const found = route(value);
    if (found) return found;
  }
  const home =
    pages.find((page) => !page.part && page.path === "/") ??
    pages.find((page) => !page.part);
  if (home) return { kind: "site", page: home };
  return route("route:/") ?? null;
}

export type DrawnBlock = {
  /** The node's id on the page: a block used twice is drawn twice. */
  key: string;
  /** The block's record; null for a block the manifest doesn't list. */
  record: DesignRecord | null;
  block: string;
  /** The name the editor's layers give it, when it was renamed. */
  label: string | null;
  /** 0 for the page's own blocks, 1 inside one of them, and on. */
  depth: number;
};

/** A site page's blocks under the page, in the order they're drawn. */
export function siteBlocks(
  page: DesignPage,
  byId: ReadonlyMap<string, DesignRecord>,
): DrawnBlock[] {
  return page.nodes
    .filter((node) => node.depth > 0)
    .map((node) => ({
      key: node.id,
      record: byId.get(`block:${node.block}`) ?? null,
      block: node.block,
      label: node.label,
      depth: node.depth - 1,
    }));
}

/** A route's parents, outermost first. */
export function routeParents(
  route: DesignRecord,
  byId: ReadonlyMap<string, DesignRecord>,
) {
  const parents: DesignRecord[] = [];
  let parent = route.parent ? byId.get(route.parent) : undefined;
  while (parent && parents.length < 20) {
    parents.unshift(parent);
    parent = parent.parent ? byId.get(parent.parent) : undefined;
  }
  return parents;
}
