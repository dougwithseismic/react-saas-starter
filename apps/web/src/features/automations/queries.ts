/*
 * Automations for people (PRD 123): the admin API's lists, one automation
 * with its numbers, the people in it and what it did lately, the public
 * one-click unsubscribe, and the segments of people (part B) with who they
 * match now.
 */
import {
  type FlowRun,
  flowActivityListSchema,
  flowDetailSchema,
  flowListSchema,
  flowPeopleSchema,
  flowUnsubscribeResultSchema,
  type PeopleSegmentRules,
  peopleSegmentCountSchema,
  peopleSegmentListSchema,
} from "@repo/contracts";
import {
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
} from "@tanstack/react-query";
import { api, post } from "../../lib/api";
import { adminKey } from "../admin/queries";

export const flowsApi = "/api/admin/automations/flows";
export const flowPath = (flowId: string) =>
  `${flowsApi}/${encodeURIComponent(flowId)}`;

/** Every automation's queries start with this, so one call refreshes all. */
export const flowsKey = [...adminKey, "flows"] as const;

export const flowListOptions = queryOptions({
  queryKey: flowsKey,
  queryFn: ({ signal }) => api(flowsApi, flowListSchema, signal),
});

export const flowDetailOptions = (flowId: string) =>
  queryOptions({
    queryKey: [...flowsKey, flowId, "detail"],
    queryFn: ({ signal }) => api(flowPath(flowId), flowDetailSchema, signal),
  });

export type FlowPeopleFilter = {
  status?: FlowRun["status"];
  step?: string;
};

/** People in an automation, 50 at a time; Show more asks for the next. */
export const flowPeopleOptions = (flowId: string, filter: FlowPeopleFilter) =>
  infiniteQueryOptions({
    queryKey: [
      ...flowsKey,
      flowId,
      "people",
      filter.status ?? "",
      filter.step ?? "",
    ],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams();
      if (filter.step) params.set("step", filter.step);
      if (filter.status) params.set("status", filter.status);
      if (pageParam) params.set("offset", String(pageParam));
      const query = params.size ? `?${params}` : "";
      return api(
        `${flowPath(flowId)}/people${query}`,
        flowPeopleSchema,
        signal,
      );
    },
    getNextPageParam: (last, _pages, lastOffset) => {
      const next = lastOffset + last.people.length;
      return last.people.length && next < last.total ? next : undefined;
    },
  });

export const flowActivityOptions = (flowId: string) =>
  queryOptions({
    queryKey: [...flowsKey, flowId, "activity"],
    queryFn: ({ signal }) =>
      api(`${flowPath(flowId)}/activity`, flowActivityListSchema, signal),
  });

/** The link at the foot of an automation's email: no sign-in needed. */
export const unsubscribeFromFlows = (token: string) =>
  post("/api/automations/unsubscribe", flowUnsubscribeResultSchema, {
    token,
  });

export const segmentsApi = "/api/admin/automations/segments";
export const segmentPath = (segmentId: string) =>
  `${segmentsApi}/${encodeURIComponent(segmentId)}`;

/** Every segment's queries; automations' choices list them too. */
export const segmentsKey = [...adminKey, "segments"] as const;

export const segmentListOptions = queryOptions({
  queryKey: segmentsKey,
  queryFn: ({ signal }) => api(segmentsApi, peopleSegmentListSchema, signal),
});

/** Who the rules match now; the last count stays up while the next loads. */
export const segmentCountOptions = (rules: PeopleSegmentRules) => {
  const json = JSON.stringify(rules);
  return queryOptions({
    queryKey: [...segmentsKey, "count", json],
    queryFn: ({ signal }) =>
      api(
        `${segmentsApi}/count?rules=${encodeURIComponent(json)}`,
        peopleSegmentCountSchema,
        signal,
      ),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
};
