/*
 * Admin → Design's canvases as plain data (PRD 107): the Components
 * canvas's columns and groups, the use counts its cards show, the page a
 * map draws, the app screens a preview can draw, where a component is used
 * and what a component instance's card says. Tested on their own in
 * tests/design.test.ts.
 */
import {
  type ComponentList,
  type DesignKind,
  type DesignPage,
  type DesignRecord,
  designKinds,
  designRecordMatches,
  isDesignComponent,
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

/**
 * Cards in `room`: as many columns as fit at `least` wide (no more than
 * `count` cards), each as wide as the columns leave, up to `most`.
 */
export function fitCards(
  room: number,
  {
    least,
    gap,
    most = Number.POSITIVE_INFINITY,
    count = Number.POSITIVE_INFINITY,
  }: { least: number; gap: number; most?: number; count?: number },
) {
  const columns = Math.max(
    1,
    Math.min(count, Math.floor((room + gap) / (least + gap))),
  );
  const width = Math.floor(
    Math.min(most, room > 0 ? (room - gap * (columns - 1)) / columns : least),
  );
  return { columns, width };
}

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** The use count a card shows. */
export function usesLabel(
  record: DesignRecord,
  uses: ReadonlyMap<string, { count: number; pages: number }>,
) {
  if (isDesignComponent(record.kind))
    return record.uses ? `In ${plural(record.uses, "file")}` : "Not used yet";
  if (record.kind === "block") {
    const use = uses.get(record.code);
    if (!use) return "Not on a page";
    return `${plural(use.count, "use")} on ${plural(use.pages, "page")}`;
  }
  return record.renders.length
    ? `Uses ${plural(record.renders.length, "component")}`
    : "Uses no components";
}

export type DrawnPage =
  | { kind: "site"; page: DesignPage }
  | { kind: "route"; route: DesignRecord };

/** The page a map's `page` value names (part B), or null: no first page. */
export function findPage(
  value: string | undefined,
  records: readonly DesignRecord[],
  pages: readonly DesignPage[],
): DrawnPage | null {
  if (!value) return null;
  if (value.startsWith("site:")) {
    const page = pages.find((each) => `site:${each.slug}` === value);
    return page ? { kind: "site", page } : null;
  }
  const route = records.find(
    (record) => record.kind === "route" && record.id === value,
  );
  return route ? { kind: "route", route } : null;
}

// Routes a preview mustn't open: they act on load (confirm an email, start
// a checkout, create a draft) or send a signed-in admin away. Admin → Pages
// draws live previews of its own; in a frame they'd stay placeholders
// (frames.ts), so it isn't drawn at all.
const unscreened = [
  "/admin/pages",
  "/admin/pages/",
  "/",
  "/sign-in",
  "/sign-up",
  "/forgot-password",
  "/reset-password",
  "/two-factor",
  "/onboarding",
  "/organisations",
  "/cart",
  "/checkout",
  "/checkout/complete",
];

/**
 * Whether a preview may open a route's address: a fixed one (a route with
 * a parameter has no one address), not the design workspace itself, not
 * one that acts when opened.
 */
export function previewable(path: string) {
  return (
    !/[$({]/.test(path) &&
    !unscreened.includes(path) &&
    !path.startsWith("/admin/design") &&
    !path.startsWith("/email/") &&
    !path.endsWith("/new")
  );
}

/**
 * The app's screens a live preview can draw (part B), by group: the routes
 * a preview may open, and a layout only when it has no index of its own. A
 * route with a parameter is in Components instead.
 */
export function screenRoutes(records: readonly DesignRecord[]) {
  const routes = records.filter(
    (record): record is DesignRecord & { path: string } =>
      record.kind === "route" && typeof record.path === "string",
  );
  const paths = new Set(routes.map((route) => route.path));
  const groups = new Map<string, (DesignRecord & { path: string })[]>();
  for (const route of routes) {
    const { path } = route;
    if (!previewable(path)) continue;
    if (!path.endsWith("/") && paths.has(`${path}/`)) continue;
    const group = groups.get(route.group);
    if (group) group.push(route);
    else groups.set(route.group, [route]);
  }
  return [...groups].map(([name, list]) => ({
    name,
    routes: list.sort((a, b) => a.path.localeCompare(b.path)),
  }));
}

/** The site pages and app screens a record is used on ("Show usage"). */
export function usesOf(
  id: string,
  records: readonly DesignRecord[],
  pages: readonly DesignPage[],
) {
  const [kind, name] = id.split(/:(.*)/);
  const onPages = new Set<string>();
  const onScreens = new Set<string>();
  if (kind === "block")
    for (const page of pages)
      if (page.nodes.some((node) => node.block === name)) onPages.add(page.id);
  for (const record of records)
    if (record.kind === "route" && record.renders.includes(id))
      onScreens.add(record.id);
  return { pages: onPages, screens: onScreens };
}

/** A component instance on a page (PRD 78): the component and variant it shows. */
export type ShownInstance = {
  component: string | null;
  variant: string | null;
};

export type InstanceCard = {
  /** "Component · Pricing card", or "Component (deleted)". */
  title: string;
  /** The variant it shows, when one is set and still there. */
  variant: string | null;
  /** The component's editor to open, when the component is there. */
  edit: { component: string; variant?: string } | null;
};

/**
 * What a component instance's card says, from the components list. Before
 * the list loads (or when it can't), it's "Component" alone; a component
 * the list doesn't have, or none, was deleted.
 */
export function instanceCard(
  instance: ShownInstance,
  components: ComponentList["components"] | undefined,
): InstanceCard {
  if (!components) return { title: "Component", variant: null, edit: null };
  const found = instance.component
    ? components.find((each) => each.id === instance.component)
    : undefined;
  if (!found)
    return { title: "Component (deleted)", variant: null, edit: null };
  const variant = instance.variant
    ? found.variants.find((each) => each.id === instance.variant)
    : undefined;
  return {
    title: `Component · ${found.name}`,
    variant: variant?.name ?? null,
    edit: {
      component: found.id,
      ...(variant ? { variant: variant.id } : {}),
    },
  };
}
