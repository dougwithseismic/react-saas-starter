import { docPath, pagePath, type TermPlanNode } from "@repo/contracts";
import type { PublicDocs } from "../docs/service.js";
import type { Pages } from "../pages/service.js";
import type { GlossaryLinkSources } from "./service.js";

/**
 * The published site pages and public docs a term's results read to list
 * the pages that link to it. Pages behind a password are left out: their
 * words aren't public.
 */
export function glossaryLinkSources({
  pages,
  docs,
}: {
  pages: () => ReturnType<Pages["publishedPages"]>;
  docs?: () => Pick<PublicDocs, "all">;
}): GlossaryLinkSources {
  return {
    pages: async () =>
      (await pages())
        .filter((page) => !page.asksForPassword)
        .map((page) => ({
          path: pagePath(page.slug),
          title: page.title,
          content: page.content as unknown as Record<string, TermPlanNode>,
        })),
    // The docs library's own cached read, not a page at a time.
    docs: async () =>
      ((await docs?.().all()) ?? []).map((doc) => ({
        path: docPath(doc.slug),
        title: doc.title,
        markdown: doc.markdown,
      })),
  };
}
