/*
 * A preview link's query and head (PRD 81, part B), apart from its view so
 * the router loads the view only on a preview.
 */
import { type PagePreview, pagePreviewSchema } from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";

export const previewOptions = (token: string) =>
  queryOptions({
    queryKey: ["preview", token],
    queryFn: ({ signal }) =>
      api(
        `/api/preview/${encodeURIComponent(token)}`,
        pagePreviewSchema,
        signal,
      ),
    // A wrong or expired link stays wrong; a reload asks again.
    retry: false,
    staleTime: 30_000,
  });

/** The route's head: the draft's title, never indexed. */
export function previewHead(data: PagePreview | null | undefined) {
  return {
    meta: [
      { title: data ? `Preview: ${data.page.title}` : "Preview" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  };
}
