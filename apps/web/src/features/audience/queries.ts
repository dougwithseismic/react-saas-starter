import {
  audienceOverviewSchema,
  downloadDetailSchema,
  downloadListSchema,
  enquiryListSchema,
  enquirySchema,
  subscriberListSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import type { AudienceSearch } from "./search";

export const audienceKey = ["admin", "audience"] as const;
const pageSize = 50;

type ListSearch = Pick<AudienceSearch, "q" | "status" | "source" | "page">;
/** The filters a list depends on; selecting a row doesn't change them. */
const listKey = ({ q, status, source, page }: ListSearch) => ({
  q,
  status,
  source,
  page,
});

/** A list or export address with the screen's filters. */
export function audiencePath(
  kind: "subscribers" | "enquiries",
  search: ListSearch,
  suffix = "",
) {
  const params = new URLSearchParams();
  if (!suffix) params.set("pageSize", String(pageSize));
  if (search.q) params.set("q", search.q);
  if (search.status) params.set("status", search.status);
  if (kind === "subscribers" && search.source)
    params.set("source", search.source);
  if (search.page && !suffix) params.set("page", String(search.page));
  const query = params.toString();
  return `/api/admin/audience/${kind}${suffix}${query ? `?${query}` : ""}`;
}

export const audienceOverviewOptions = queryOptions({
  queryKey: [...audienceKey, "overview"],
  queryFn: ({ signal }) =>
    api("/api/admin/audience/overview", audienceOverviewSchema, signal),
});

export const subscribersOptions = (search: ListSearch) =>
  queryOptions({
    queryKey: [...audienceKey, "subscribers", listKey(search)],
    queryFn: ({ signal }) =>
      api(audiencePath("subscribers", search), subscriberListSchema, signal),
    placeholderData: (previous) => previous,
  });

export const enquiriesOptions = (search: ListSearch) =>
  queryOptions({
    queryKey: [...audienceKey, "enquiries", listKey(search)],
    queryFn: ({ signal }) =>
      api(audiencePath("enquiries", search), enquiryListSchema, signal),
    placeholderData: (previous) => previous,
  });

/** One enquiry: an emailed link to one that isn't on the list's page. */
export const enquiryOptions = (id: string) =>
  queryOptions({
    queryKey: [...audienceKey, "enquiry", id],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/audience/enquiries/${encodeURIComponent(id)}`,
        enquirySchema,
        signal,
      ),
  });

export const downloadsOptions = queryOptions({
  queryKey: [...audienceKey, "downloads"],
  queryFn: ({ signal }) =>
    api("/api/admin/audience/downloads", downloadListSchema, signal),
});

export const downloadOptions = (id: string) =>
  queryOptions({
    queryKey: [...audienceKey, "download", id],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/audience/downloads/${encodeURIComponent(id)}`,
        downloadDetailSchema,
        signal,
      ),
  });
