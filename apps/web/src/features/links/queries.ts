/*
 * Short links' remote data (PRD 148): Admin → Links' list, a link with its
 * history and swaps, its stats, a rotation's results, the destination
 * picker's pages, the QR designer's preview and Analytics → Links.
 */
import {
  type AnalyticsWindow,
  type LinkStatRange,
  linkDestinationListSchema,
  linkDetailSchema,
  linkStatsSchema,
  linksReportSchema,
  linkVariantResultsSchema,
  type QrDesign,
  qrPreviewSchema,
  rotationResultsSchema,
  type ShortLinkKind,
  shortDomainStatusSchema,
  shortLinkListSchema,
  variantLinksSchema,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { queryString } from "../store/queries";

export const linksKey = ["admin", "links"] as const;

export type LinkListQuery = {
  q?: string;
  tag?: string;
  archived?: boolean;
  /** The site's own links or affiliates' (part C2); both unless set. */
  kind?: ShortLinkKind;
};

export const linkListOptions = (query: LinkListQuery) =>
  queryOptions({
    queryKey: [...linksKey, "list", query],
    queryFn: ({ signal }) =>
      api(`/api/admin/links${queryString(query)}`, shortLinkListSchema, signal),
    placeholderData: keepPreviousData,
  });

export const linkOptions = (linkId: string) =>
  queryOptions({
    queryKey: [...linksKey, "one", linkId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/links/${encodeURIComponent(linkId)}`,
        linkDetailSchema,
        signal,
      ),
  });

export const linkStatsOptions = (linkId: string, range: LinkStatRange) =>
  queryOptions({
    queryKey: [...linksKey, "stats", linkId, range],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/links/${encodeURIComponent(linkId)}/stats?range=${range}`,
        linkStatsSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

/** How a rotating link's destinations are doing (part B). */
export const linkRotationOptions = (linkId: string) =>
  queryOptions({
    queryKey: [...linksKey, "rotation", linkId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/links/${encodeURIComponent(linkId)}/rotation`,
        rotationResultsSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

/** The tests on a link's pages, by variant (PRD 149). */
export const linkVariantsOptions = (linkId: string) =>
  queryOptions({
    queryKey: [...linksKey, "variants", linkId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/links/${encodeURIComponent(linkId)}/variants`,
        linkVariantResultsSchema,
        signal,
      ),
  });

/** The short domain (part C): its host, state and the records to add. */
export const shortDomainOptions = queryOptions({
  queryKey: [...linksKey, "domain"],
  queryFn: ({ signal }) =>
    api("/api/admin/links/domain", shortDomainStatusSchema, signal),
});

export const linkDestinationsOptions = queryOptions({
  queryKey: [...linksKey, "destinations"],
  queryFn: ({ signal }) =>
    api("/api/admin/links/destinations", linkDestinationListSchema, signal),
  staleTime: 60_000,
});

/** The designer's live preview, drawn by the server as downloads are. */
export const qrPreviewOptions = (key: string, design: QrDesign) =>
  queryOptions({
    queryKey: [...linksKey, "qr-preview", key, design],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/links/qr-preview${queryString({ key, ...design })}`,
        qrPreviewSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
    staleTime: Number.POSITIVE_INFINITY,
  });

/** A test's link per variant (PRD 149 part B), for its page in Experiments. */
export const variantLinksOptions = (experimentId: string) =>
  queryOptions({
    queryKey: [...linksKey, "variant-links", experimentId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/links/variant-links${queryString({ experimentId })}`,
        variantLinksSchema,
        signal,
      ),
  });

export const linksReportOptions = (days: AnalyticsWindow) =>
  queryOptions({
    queryKey: [...linksKey, "report", days],
    queryFn: ({ signal }) =>
      api(`/api/admin/analytics/links?days=${days}`, linksReportSchema, signal),
    placeholderData: keepPreviousData,
  });

/** After a change: the list, the link and its stats read again. */
/** Everything about links is stale, but for the one link the caller just set. */
export const refreshLinks = (except?: string) =>
  queryClient.invalidateQueries({
    queryKey: linksKey,
    // The destinations list is the site's content, not the links: a save
    // doesn't change it (the Variant field reads it on every link form).
    predicate: (query) =>
      query.queryKey[2] !== "destinations" &&
      !(except && query.queryKey[2] === "one" && query.queryKey[3] === except),
  });

/** A link's QR code file, for a download or an <img>. */
export const qrFile = (
  linkId: string,
  file: "qr.svg" | "qr.png" | "qr.pdf",
  query: Record<string, string | number | boolean | undefined> = {},
) =>
  `/api/admin/links/${encodeURIComponent(linkId)}/${file}${queryString(query)}`;
