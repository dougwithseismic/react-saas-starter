/*
 * Campaigns' remote data (PRD 145, part C): the list and a campaign's
 * reach. A campaign is a newsletter post, so it loads, saves and sends
 * through the newsletter's queries, under the newsletter key, and every
 * newsletter refresh reads these again too.
 */
import { campaignListSchema, campaignReachSchema } from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { newsletterApi, newsletterKey } from "../../newsletter/queries";
import { queryString } from "../../store/queries";

export const campaignsApi = `${newsletterApi}/campaigns`;

export const campaignListOptions = queryOptions({
  queryKey: [...newsletterKey, "campaigns"],
  queryFn: ({ signal }) => api(campaignsApi, campaignListSchema, signal),
});

/**
 * Who a campaign reaches now: its saved segment, or `segmentId` (the
 * editor's unsaved pick).
 */
export const campaignReachOptions = (id: string, segmentId?: string | null) =>
  queryOptions({
    queryKey: [...newsletterKey, "campaign-reach", id, segmentId ?? null],
    queryFn: ({ signal }) =>
      api(
        `${campaignsApi}/${encodeURIComponent(id)}/reach${queryString({
          segmentId: segmentId ?? undefined,
        })}`,
        campaignReachSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
    // Each count reads the whole list (and is rate limited): not again on
    // every refocus. A newsletter refresh still counts again.
    staleTime: 5 * 60_000,
  });
