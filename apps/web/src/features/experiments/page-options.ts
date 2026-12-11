/*
 * Groups testable pages into searchable Combobox options so picking from
 * 160+ site pages stays fast and clear. Root pages sit under Marketing,
 * folder pages group by their top-level folder, and non-addressable pages
 * (Course, Product) sit under System & templates.
 */
import {
  coursePageSlugs,
  coursePath,
  homeSlug,
  type PageSummary,
  pageHasAddress,
  pagePath,
} from "@repo/contracts";
import type { ComboboxOption } from "@repo/ui";
import { testPageLabel } from "./test-path";

function formatFolderLabel(folder: string) {
  const spaced = folder.replace(/[-_]+/g, " ").trim();
  const first = spaced.charAt(0);
  return first ? first.toUpperCase() + spaced.slice(1) : "Marketing";
}

function pageGroup(slug: string): { rank: number; label: string } {
  if (!pageHasAddress(slug)) return { rank: 2, label: "System & templates" };
  const slash = slug.indexOf("/");
  if (slash === -1) return { rank: 0, label: "Marketing" };
  return { rank: 1, label: formatFolderLabel(slug.slice(0, slash)) };
}

export function buildTestablePageOptions(
  pages: readonly PageSummary[],
  course?: string | null,
): ComboboxOption[] {
  const sorted = [...pages].sort((a, b) => {
    const ga = pageGroup(a.slug);
    const gb = pageGroup(b.slug);
    if (ga.rank !== gb.rank) return ga.rank - gb.rank;
    if (ga.label !== gb.label)
      return ga.label.localeCompare(gb.label, "en-GB", { sensitivity: "base" });
    if (ga.rank === 0) {
      const aHome = a.slug === homeSlug ? 0 : 1;
      const bHome = b.slug === homeSlug ? 0 : 1;
      if (aHome !== bHome) return aHome - bHome;
    }
    const byTitle = a.title.localeCompare(b.title, "en-GB", {
      sensitivity: "base",
    });
    if (byTitle !== 0) return byTitle;
    return a.slug.localeCompare(b.slug, "en-GB", { sensitivity: "base" });
  });

  return sorted.map((page) => {
    const group = pageGroup(page.slug).label;
    const description =
      page.slug === coursePageSlugs.course
        ? `courses drawn with it${course ? `, e.g. ${coursePath(course)}` : ""}`
        : pagePath(page.slug);
    return {
      value: page.id,
      label: page.title,
      description,
      group,
      badge: page.status !== "published" ? "Draft" : undefined,
      keywords: [page.slug, pagePath(page.slug), testPageLabel(page, course)],
    };
  });
}
