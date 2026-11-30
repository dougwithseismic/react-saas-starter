import { siteSearchResultsSchema } from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "../../../lib/api";

/** The site's results for a query, in the page's language (PRD 80, part F). */
export const siteSearchOptions = (query: string, language?: string) =>
  queryOptions({
    queryKey: ["site-search", language ?? "", query],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ q: query });
      if (language) params.set("language", language);
      return api(`/api/site/search?${params}`, siteSearchResultsSchema, signal);
    },
    enabled: query.length > 0,
    staleTime: 30_000,
    // The last results stay while the next arrive, so the list doesn't blink.
    placeholderData: keepPreviousData,
    retry: false,
  });
