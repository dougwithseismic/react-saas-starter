/*
 * Where the site's own colour styles are used (PRD 77, part B), so the
 * Styles tab can say so before one is removed: layers that name a colour
 * that's gone lose it. A layer names a colour style as `var(--c-<id>)` in
 * its props or styles (that's what the colour pickers write, `colorRef`),
 * so, as the media library's Used on does (media/usage-sources.ts), a
 * pattern over the stored JSON picks the rows and the ids are read from
 * them here.
 *
 * The places: pages, the header, footer and overlays included (the draft,
 * the published copy and the page's own head code), their translations,
 * split tests' variants and audiences' content (each named as its page),
 * reusable components (draft and published; a deleted one is left out),
 * forms (their definition, screens and layout, draft and published) and saved page
 * templates. Old page versions aren't: one restored brings back what it
 * held, as it does for a removed block.
 */
import {
  isOverlaySlug,
  isPartSlug,
  pagePath,
  type SiteStylesUsage,
  type SiteStyleUsage,
  siteParts,
  siteStyleUsageKinds,
} from "@repo/contracts";
import {
  type AnyPgColumn,
  and,
  type Database,
  eq,
  isNull,
  or,
  schema,
  sql,
} from "@repo/db";

const {
  experimentVariants,
  experiments,
  forms,
  pageRules,
  pageTemplates,
  pageTranslations,
  pages,
  siteComponents,
} = schema;

/** A site colour's reference in stored text, for Postgres's `~`. */
const refPattern = "var\\(\\s*--c-[a-z0-9]{6}";
/** The same, reading the colour's id (and no longer id that starts alike). */
const refs = /var\(\s*--(c-[a-z0-9]{6})(?![a-z0-9-])/g;

/** The site's own colour styles these values name, anywhere inside them. */
export function colorRefsIn(...values: unknown[]): Set<string> {
  const found = new Set<string>();
  for (const value of values) {
    if (value === null || value === undefined) continue;
    const text = typeof value === "string" ? value : JSON.stringify(value);
    for (const match of text.matchAll(refs)) if (match[1]) found.add(match[1]);
  }
  return found;
}

/** A page as a place: the header, footer and overlays by what they are. */
function pagePlace(row: {
  id: string;
  slug: string;
  title: string;
}): SiteStyleUsage {
  return {
    kind: "page",
    id: row.id,
    title:
      row.slug === siteParts.header
        ? "Site header"
        : row.slug === siteParts.footer
          ? "Site footer"
          : isOverlaySlug(row.slug)
            ? `Overlay: ${row.title}`
            : row.title,
    path: isPartSlug(row.slug) ? "" : pagePath(row.slug),
    edit: `/admin/pages/${encodeURIComponent(row.id)}/edit`,
  };
}

const kindOrder = new Map<string, number>(
  siteStyleUsageKinds.map((kind, at) => [kind, at]),
);
const byPlace = (a: SiteStyleUsage, b: SiteStyleUsage) =>
  (kindOrder.get(a.kind) ?? 0) - (kindOrder.get(b.kind) ?? 0) ||
  a.title.localeCompare(b.title);

export function createStyleUsage(db: Database) {
  const has = (...columns: AnyPgColumn[]) =>
    or(...columns.map((column) => sql`${column}::text ~ ${refPattern}`));
  const pageColumns = { id: pages.id, slug: pages.slug, title: pages.title };
  return {
    /** Every place that uses each of the site's own colours, by its id. */
    async colors(): Promise<SiteStylesUsage> {
      const [own, translated, variants, rules, components, formRows, saved] =
        await Promise.all([
          db
            .select({
              ...pageColumns,
              content: pages.content,
              published: pages.published,
              headCode: pages.headCode,
            })
            .from(pages)
            .where(has(pages.content, pages.published, pages.headCode)),
          db
            .select({
              ...pageColumns,
              content: pageTranslations.content,
              published: pageTranslations.published,
            })
            .from(pageTranslations)
            .innerJoin(pages, eq(pages.id, pageTranslations.pageId))
            .where(has(pageTranslations.content, pageTranslations.published)),
          db
            .select({ ...pageColumns, content: experimentVariants.content })
            .from(experimentVariants)
            .innerJoin(
              experiments,
              eq(experiments.id, experimentVariants.experimentId),
            )
            .innerJoin(pages, eq(pages.id, experiments.pageId))
            .where(has(experimentVariants.content)),
          db
            .select({ ...pageColumns, content: pageRules.content })
            .from(pageRules)
            .innerJoin(pages, eq(pages.id, pageRules.pageId))
            .where(has(pageRules.content)),
          db
            .select({
              id: siteComponents.id,
              name: siteComponents.name,
              draft: siteComponents.draft,
              published: siteComponents.published,
            })
            .from(siteComponents)
            .where(
              and(
                isNull(siteComponents.deletedAt),
                has(siteComponents.draft, siteComponents.published),
              ),
            ),
          db
            .select({
              id: forms.id,
              name: forms.name,
              draft: forms.draft,
              published: forms.published,
              screens: forms.screens,
              publishedScreens: forms.publishedScreens,
              layout: forms.layout,
              publishedLayout: forms.publishedLayout,
            })
            .from(forms)
            .where(
              has(
                forms.draft,
                forms.published,
                forms.screens,
                forms.publishedScreens,
                forms.layout,
                forms.publishedLayout,
              ),
            ),
          db
            .select({
              id: pageTemplates.id,
              name: pageTemplates.name,
              content: pageTemplates.content,
            })
            .from(pageTemplates)
            .where(has(pageTemplates.content)),
        ]);
      const found = new Map<string, Map<string, SiteStyleUsage>>();
      const add = (place: SiteStyleUsage, ...values: unknown[]) => {
        for (const id of colorRefsIn(...values)) {
          const places = found.get(id) ?? new Map<string, SiteStyleUsage>();
          places.set(`${place.kind}:${place.id}`, place);
          found.set(id, places);
        }
      };
      for (const row of own)
        add(pagePlace(row), row.content, row.published, row.headCode);
      for (const row of translated)
        add(pagePlace(row), row.content, row.published);
      for (const row of [...variants, ...rules])
        add(pagePlace(row), row.content);
      for (const row of components)
        add(
          {
            kind: "component",
            id: row.id,
            title: `${row.name} (component)`,
            path: "",
            edit: "/admin/pages",
          },
          row.draft,
          row.published,
        );
      for (const row of formRows)
        add(
          {
            kind: "form",
            id: row.id,
            title: `${row.name} (form)`,
            path: "",
            edit: `/admin/forms/${encodeURIComponent(row.id)}`,
          },
          row.draft,
          row.published,
          row.screens,
          row.publishedScreens,
          row.layout,
          row.publishedLayout,
        );
      for (const row of saved)
        add(
          {
            kind: "template",
            id: row.id,
            title: `${row.name} (saved page template)`,
            path: "",
            edit: "/admin/pages",
          },
          row.content,
        );
      return {
        colors: Object.fromEntries(
          [...found].map(([id, places]) => [
            id,
            [...places.values()].sort(byPlace),
          ]),
        ),
      };
    },
  };
}
export type StyleUsage = ReturnType<typeof createStyleUsage>;
