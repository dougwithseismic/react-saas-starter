import {
  adminGlossaryListSchema,
  adminGlossaryTermSchema,
  type GlossaryImportInput,
  type GlossaryLetter,
  type GlossaryListView,
  type GlossaryStatus,
  glossaryImportResultSchema,
  glossaryMissingSchema,
  glossaryResultsSchema,
  glossaryTranslationListSchema,
  glossaryTranslationSchema,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api, post, remove } from "../../../lib/api";
import { adminKey } from "../../admin/queries";

// Under the admin key, so admin-wide invalidation refreshes these too.
export const glossaryAdminKey = [...adminKey, "glossary"] as const;

export const termPath = (termId: string) =>
  `/api/admin/glossary/${encodeURIComponent(termId)}`;

export const adminGlossaryOptions = (search: {
  q?: string;
  status?: GlossaryStatus;
  show?: GlossaryListView;
  letter?: GlossaryLetter;
}) =>
  queryOptions({
    queryKey: [
      ...glossaryAdminKey,
      "list",
      search.q ?? "",
      search.status ?? "",
      search.show ?? "",
      search.letter ?? "",
    ],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (search.q) params.set("q", search.q);
      if (search.status) params.set("status", search.status);
      if (search.show) params.set("show", search.show);
      if (search.letter) params.set("letter", search.letter);
      const query = params.size ? `?${params}` : "";
      return api(
        `/api/admin/glossary${query}`,
        adminGlossaryListSchema,
        signal,
      );
    },
    placeholderData: keepPreviousData,
  });

export const adminTermOptions = (termId: string) =>
  queryOptions({
    queryKey: [...glossaryAdminKey, "term", termId],
    queryFn: ({ signal }) =>
      api(termPath(termId), adminGlossaryTermSchema, signal),
  });

/** Its views, link clicks and the pages that link to it. */
export const termResultsOptions = (termId: string) =>
  queryOptions({
    queryKey: [...glossaryAdminKey, "results", termId],
    queryFn: ({ signal }) =>
      api(`${termPath(termId)}/results`, glossaryResultsSchema, signal),
  });

/** What visitors searched the glossary for and didn't find. */
export const glossaryMissingOptions = queryOptions({
  queryKey: [...glossaryAdminKey, "missing"],
  queryFn: ({ signal }) =>
    api("/api/admin/glossary/missing", glossaryMissingSchema, signal),
});

/** Import from a CSV, Framer or Webflow (part B): the preview, then the import. */
export const glossaryImports = {
  preview: (input: GlossaryImportInput) =>
    post(
      "/api/admin/glossary/import/preview",
      glossaryImportResultSchema,
      input,
    ),
  apply: (input: GlossaryImportInput) =>
    post("/api/admin/glossary/import", glossaryImportResultSchema, input),
};

/** Every term as CSV, in the columns the import reads. */
export const glossaryExportUrl = "/api/admin/glossary/export.csv";

/* Translations (part B) ------------------------------------------------ */

export const termTranslationsPath = (termId: string) =>
  `${termPath(termId)}/translations`;
export const termTranslationPath = (termId: string, language: string) =>
  `${termTranslationsPath(termId)}/${encodeURIComponent(language)}`;

/** The term's translations, with the site's other languages. */
export const termTranslationsKey = (termId: string) =>
  [...glossaryAdminKey, "translations", termId] as const;

export const termTranslationsOptions = (termId: string) =>
  queryOptions({
    queryKey: termTranslationsKey(termId),
    queryFn: ({ signal }) =>
      api(termTranslationsPath(termId), glossaryTranslationListSchema, signal),
  });

export const termTranslationOptions = (termId: string, language: string) =>
  queryOptions({
    queryKey: [...termTranslationsKey(termId), language],
    queryFn: ({ signal }) =>
      api(
        termTranslationPath(termId, language),
        glossaryTranslationSchema,
        signal,
      ),
  });

/** Starting, publishing and removing a translation. Saves are the editor's. */
export const termTranslations = {
  start: (termId: string, language: string) =>
    post(termTranslationsPath(termId), glossaryTranslationSchema, {
      language,
    }),
  publish: (termId: string, language: string, baseUpdatedAt: string) =>
    post(
      `${termTranslationPath(termId, language)}/publish`,
      glossaryTranslationSchema,
      { baseUpdatedAt },
    ),
  unpublish: (termId: string, language: string) =>
    post(
      `${termTranslationPath(termId, language)}/unpublish`,
      glossaryTranslationSchema,
      {},
    ),
  remove: (termId: string, language: string) =>
    remove(termTranslationPath(termId, language)),
};
