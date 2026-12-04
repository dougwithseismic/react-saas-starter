/*
 * Instances on what visitors get (PRD 78): every page tree the server hands
 * out (a page, its header and footer, overlays, a split test's variant, an
 * audience's content, a preview) has its instances expanded into plain
 * layers, so the HTML is the same as for layers placed by hand and nothing
 * is fetched in the browser. Live answers use published components (never
 * a draft variant); a preview link shows what publishing the page would put
 * live with "Publish page and component", the default: the components'
 * drafts, the variants the page shows made ready, other draft variants as
 * Default.
 */
import {
  type ComponentData,
  componentIdsIn,
  componentLimits,
  expandInstances,
  type NamedComponent,
  type PageContent,
  readyVariants,
  variantsShownIn,
  withNested,
} from "@repo/contracts";
import type { Pages } from "../pages/service.js";
import type { Components, LiveComponents } from "./service.js";

type Options = { drafts: boolean; only?: ReadonlySet<string> };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A Craft tree: nodes by id, a Page at ROOT. */
function isTree(value: Record<string, unknown>): value is PageContent {
  const root = value.ROOT;
  return (
    isRecord(root) &&
    isRecord(root.type) &&
    root.type.resolvedName === "Page" &&
    Array.isArray(root.nodes)
  );
}
/** `value` with each page tree in it, at any depth, passed through `each`. */
export function mapTrees<T>(
  value: T,
  each: (tree: PageContent) => PageContent,
  depth = 0,
): T {
  if (depth > 6 || typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((item) => {
      const next = mapTrees(item, each, depth + 1);
      if (next !== item) changed = true;
      return next;
    });
    return (changed ? out : value) as T;
  }
  const record = value as Record<string, unknown>;
  if (isTree(record)) return each(record) as T;
  let out: Record<string, unknown> | null = null;
  for (const [key, item] of Object.entries(record)) {
    const next = mapTrees(item, each, depth + 1);
    if (next !== item) {
      out ??= { ...record };
      out[key] = next;
    }
  }
  return (out ?? value) as T;
}

/** The ids of the components used in every page tree in `value`. */
export function componentIdsInTrees(value: unknown): Set<string> {
  const ids = new Set<string>();
  mapTrees(value, (tree) => {
    for (const id of componentIdsIn(tree)) ids.add(id);
    return tree;
  });
  return ids;
}

/** `ids` and the components inside them in `components`, through any chain. */
const andInside = (
  ids: Iterable<string>,
  components: ReadonlyMap<string, ComponentData>,
) =>
  withNested(ids, (id) => {
    const data = components.get(id);
    return data && componentIdsIn(data.tree);
  });

/**
 * The drafts of `ids` and of the components inside them, a level at a time,
 * `componentLimits.depth` levels deep (part B2): `drafts`, and `ids`, every
 * one met, with any deleted and never published.
 */
export async function nestedDrafts(
  ids: Iterable<string>,
  fetch: (ids: string[]) => Promise<Map<string, NamedComponent>>,
) {
  const all = new Set(ids);
  const drafts = new Map<string, NamedComponent>();
  let wanted = [...all];
  for (let depth = 1; wanted.length > 0; depth += 1) {
    const level = await fetch(wanted);
    wanted = [];
    for (const [id, data] of level) {
      drafts.set(id, data);
      if (depth < componentLimits.depth)
        for (const each of componentIdsIn(data.tree))
          if (!all.has(each)) {
            all.add(each);
            wanted.push(each);
          }
    }
  }
  return { ids: all, drafts };
}

/** Every page tree in `value`, at any depth, with its instances expanded. */
export const expandTrees = <T>(
  value: T,
  components: ReadonlyMap<string, ComponentData>,
  options: Options,
): T => mapTrees(value, (tree) => expandInstances(tree, components, options));

/**
 * The published components for `value`'s trees: the kept ones, or read
 * again when one they use isn't among them, or the trees were published
 * since they were read (by another process, as the site patch publishes
 * its sample components with the pages that hold them). `since` is when
 * the trees were last published, if known.
 */
async function liveFor(
  value: unknown,
  components: Pick<Components, "live">,
  kept?: LiveComponents,
  since?: number,
): Promise<LiveComponents> {
  // The ones inside them too (part B2), as far as the kept copies know.
  const need = kept
    ? andInside(componentIdsInTrees(value), kept)
    : componentIdsInTrees(value);
  if (kept && since === undefined && [...need].every((id) => kept.has(id)))
    return kept;
  return components.live(undefined, need, since);
}

/** The latest of these dates, in milliseconds; none, undefined. */
function latest(dates: (string | null | undefined)[]): number | undefined {
  let last: number | undefined;
  for (const date of dates)
    if (date) last = Math.max(last ?? 0, Date.parse(date));
  return last;
}

/**
 * The later of a page's own date and its components' publishes, those
 * inside them too.
 */
function datedBy(
  updatedAt: string,
  trees: PageContent[],
  live: LiveComponents,
): string {
  let latest = updatedAt;
  for (const tree of trees)
    for (const id of andInside(componentIdsIn(tree), live)) {
      const at = live.get(id)?.publishedAt.toISOString();
      if (at && at > latest) latest = at;
    }
  return latest;
}

/**
 * The pages service as visitors see it: its public answers (a page with its
 * parts, the published list search, the llms files and the sitemap read,
 * and the content audiences and tests show) with instances expanded, and
 * each page dated by its last publish or its components', whichever's later.
 */
export function withLiveComponents(
  pages: Pages,
  components: Pick<Components, "live">,
): Pages {
  const live = { drafts: false };
  return {
    ...pages,
    site: async (...args: Parameters<Pages["site"]>) => {
      const [page, kept] = await Promise.all([
        pages.site(...args),
        components.live(),
      ]);
      const since = latest([
        page?.page.publishedAt,
        page?.header?.publishedAt,
        page?.footer?.publishedAt,
      ]);
      return expandTrees(
        page,
        await liveFor(page, components, kept, since),
        live,
      );
    },
    publishedPages: async () => {
      const [list, kept] = await Promise.all([
        pages.publishedPages(),
        components.live(),
      ]);
      const found = await liveFor(
        list,
        components,
        kept,
        latest(
          list.flatMap((page) => [
            page.publishedAt,
            ...page.translations.map((copy) => copy.updatedAt),
          ]),
        ),
      );
      // Expanded even with no component published, so an instance left on
      // a page reads the same (as nothing) to search, llms and the sitemap.
      return list.map((page) => {
        const expanded = expandTrees(page, found, live);
        const trees = page.translations.map((copy) => copy.content);
        return {
          ...expanded,
          updatedAt: datedBy(page.updatedAt, [page.content, ...trees], found),
          translations: expanded.translations.map((copy, index) => ({
            ...copy,
            updatedAt: datedBy(
              copy.updatedAt,
              trees.slice(index, index + 1),
              found,
            ),
          })),
        };
      });
    },
    alternateContents: async (
      ...args: Parameters<Pages["alternateContents"]>
    ) => {
      const [contents, kept] = await Promise.all([
        pages.alternateContents(...args),
        components.live(),
      ]);
      return expandTrees(
        contents,
        await liveFor(contents, components, kept),
        live,
      );
    },
  };
}

/** Expands a public answer's trees with published components. */
export async function expandLive<T>(
  value: T,
  components: Pick<Components, "live">,
): Promise<T> {
  return expandTrees(value, await liveFor(value, components), {
    drafts: false,
  });
}

/**
 * Expands a preview's trees as "Publish page and component" (the default)
 * would put them live: with the drafts of the components in them, the
 * variants the trees show made ready as that publish makes them, and any
 * other draft variant as Default.
 */
export async function expandDrafts<T>(
  value: T,
  components: Pick<Components, "drafts">,
): Promise<T> {
  const ids = componentIdsInTrees(value);
  if (ids.size === 0) return value;
  // The drafts of the ones inside them too (part B2), and the variants
  // each is shown in, on a page or inside another's draft.
  const { drafts } = await nestedDrafts(ids, (wanted) =>
    components.drafts(wanted),
  );
  const trees: PageContent[] = [];
  mapTrees(value, (tree) => {
    trees.push(tree);
    return tree;
  });
  const shown = variantsShownIn([
    ...trees,
    ...[...drafts.values()].map((data) => data.tree),
  ]);
  const ready = new Map(
    [...drafts].map(([id, data]) => [
      id,
      readyVariants(data, [...(shown.get(id) ?? [])]),
    ]),
  );
  return expandTrees(value, ready, { drafts: false });
}
